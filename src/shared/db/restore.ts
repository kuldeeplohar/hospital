import pg from "pg";
import { readStoredZip } from "@/shared/zip-read";
import { TENANT_MIGRATIONS_DIR, createDatabaseIfMissing, loadMigrations, migrateDatabase, withDatabase } from "./migrator";

/**
 * Restores a client export (ZIP of JSON lines per table) into a NEW database:
 * create, migrate to the current schema, then load every table with triggers
 * paused (so append-only/immutability guards and foreign-key order do not
 * block a faithful copy). Finally verifies row counts against the manifest.
 */
export async function restoreExport(adminUrl: string, zip: Uint8Array, newDbName: string): Promise<{ tables: number; rows: number; mismatches: string[] }> {
  const files = readStoredZip(zip);
  const manifestRaw = files.get("manifest.json");
  if (!manifestRaw) throw new Error("manifest.json missing");
  const manifest = JSON.parse(new TextDecoder().decode(manifestRaw)) as { tables: { table: string; rows: number }[] };
  const created = await createDatabaseIfMissing(adminUrl, newDbName);
  if (!created) throw new Error(`Database ${newDbName} already exists; restore only into a new database`);
  const url = withDatabase(adminUrl, newDbName);
  await migrateDatabase(url, await loadMigrations(TENANT_MIGRATIONS_DIR));
  const client = new pg.Client({ connectionString: url, options: "-c TimeZone=UTC" });
  await client.connect();
  let rows = 0;
  const mismatches: string[] = [];
  try {
    await client.query("BEGIN");
    await client.query("SET session_replication_role = replica");
    const { rows: cols } = await client.query<{ table_name: string; column_name: string; data_type: string }>(
      `SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = 'public'`,
    );
    for (const { table } of manifest.tables) {
      if (table.startsWith("_")) continue;
      const data = files.get(`data/${table}.jsonl`);
      if (!data) { mismatches.push(`${table}: file missing`); continue; }
      const lines = new TextDecoder().decode(data).split("\n").filter(Boolean);
      const types = new Map(cols.filter((c) => c.table_name === table).map((c) => [c.column_name, c.data_type]));
      if (!types.size) { mismatches.push(`${table}: table not in current schema`); continue; }
      for (const line of lines) {
        const obj = JSON.parse(line) as Record<string, unknown>;
        const keys = Object.keys(obj).filter((k) => types.has(k));
        const values = keys.map((k) => {
          const v = obj[k];
          const type = types.get(k)!;
          if (v === null || v === undefined) return null;
          if (type === "jsonb" || type === "json") return JSON.stringify(v);
          if (type === "ARRAY") return v;
          return v;
        });
        const sql = `INSERT INTO "${table.replace(/"/g, '""')}" (${keys.map((k) => `"${k.replace(/"/g, '""')}"`).join(", ")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(", ")})`;
        await client.query(sql, values);
        rows++;
      }
    }
    // Counters and identity sequences continue after the restored values.
    await client.query(`SELECT setval(pg_get_serial_sequence('"AuditLog"', 'id'), COALESCE((SELECT max(id) FROM "AuditLog"), 0) + 1, false)`);
    await client.query("SET session_replication_role = DEFAULT");
    await client.query("COMMIT");
    for (const { table, rows: expected } of manifest.tables) {
      if (table.startsWith("_")) continue;
      const { rows: r } = await client.query<{ n: string }>(`SELECT count(*)::text AS n FROM "${table.replace(/"/g, '""')}"`).catch(() => ({ rows: [{ n: "-1" }] }));
      if (Number(r[0]?.n) !== expected) mismatches.push(`${table}: expected ${expected}, got ${r[0]?.n}`);
    }
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    await client.end();
  }
  return { tables: manifest.tables.length, rows, mismatches };
}
