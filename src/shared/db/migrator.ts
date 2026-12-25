import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { sha256 } from "@/shared/crypto";

/**
 * Plain-SQL migration runner used for the control database and every client
 * database. Each migration folder holds one migration.sql and is applied once,
 * in name order, inside its own transaction, under an advisory lock.
 *
 * Rules for writing migrations (backward compatible):
 *   1. add new columns/tables first (nullable or with defaults),
 *   2. move data in a later step,
 *   3. remove old columns only in a later release.
 */
export interface MigrationFile {
  name: string;
  sql: string;
  checksum: string;
}

export async function loadMigrations(dir: string): Promise<MigrationFile[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const names = entries.filter((e) => e.isDirectory()).map((e) => e.name).sort();
  const out: MigrationFile[] = [];
  for (const name of names) {
    const sql = await readFile(path.join(dir, name, "migration.sql"), "utf8");
    out.push({ name, sql, checksum: sha256(sql.replace(/\r\n/g, "\n")) });
  }
  return out;
}

export interface MigrateResult {
  applied: string[];
  skipped: string[];
}

const LOCK_KEY = 727_270_001;

export async function migrateDatabase(connectionString: string, migrations: MigrationFile[]): Promise<MigrateResult> {
  const client = new pg.Client({ connectionString, options: "-c TimeZone=UTC" });
  await client.connect();
  const applied: string[] = [];
  const skipped: string[] = [];
  try {
    await client.query("SELECT pg_advisory_lock($1)", [LOCK_KEY]);
    await client.query(`CREATE TABLE IF NOT EXISTS "_setu_migrations" (
      name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
    const { rows } = await client.query<{ name: string; checksum: string }>(`SELECT name, checksum FROM "_setu_migrations"`);
    const done = new Map(rows.map((r) => [r.name, r.checksum]));
    for (const m of migrations) {
      const previous = done.get(m.name);
      if (previous) {
        if (previous !== m.checksum) {
          throw new Error(`Migration ${m.name} was changed after it was applied. Write a new migration instead.`);
        }
        skipped.push(m.name);
        continue;
      }
      await client.query("BEGIN");
      try {
        await client.query(m.sql);
        await client.query(`INSERT INTO "_setu_migrations" (name, checksum) VALUES ($1, $2)`, [m.name, m.checksum]);
        await client.query("COMMIT");
        applied.push(m.name);
      } catch (err) {
        await client.query("ROLLBACK");
        throw new Error(`Migration ${m.name} failed: ${(err as Error).message}`);
      }
    }
  } finally {
    await client.query("SELECT pg_advisory_unlock($1)", [LOCK_KEY]).catch(() => undefined);
    await client.end();
  }
  return { applied, skipped };
}

export async function latestMigrationName(dir: string): Promise<string | undefined> {
  const all = await loadMigrations(dir);
  return all.at(-1)?.name;
}

export const CONTROL_MIGRATIONS_DIR = path.resolve(process.cwd(), "prisma/control/migrations");
export const TENANT_MIGRATIONS_DIR = path.resolve(process.cwd(), "prisma/tenant/migrations");

/** Builds a connection string for another database on the same server. */
export function withDatabase(connectionString: string, database: string): string {
  const url = new URL(connectionString);
  url.pathname = `/${database}`;
  return url.toString();
}

export function assertSafeDbName(name: string): void {
  if (!/^[a-z][a-z0-9_]{2,62}$/.test(name)) throw new Error("Unsafe database name");
}

export async function createDatabaseIfMissing(adminUrl: string, dbName: string): Promise<boolean> {
  assertSafeDbName(dbName);
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    const { rowCount } = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
    if (rowCount) return false;
    await client.query(`CREATE DATABASE "${dbName}"`);
    return true;
  } finally {
    await client.end();
  }
}

export async function dropDatabaseIfExists(adminUrl: string, dbName: string): Promise<void> {
  assertSafeDbName(dbName);
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    await client.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
  } finally {
    await client.end();
  }
}
