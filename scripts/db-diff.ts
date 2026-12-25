/**
 * Generates the next migration SQL from a schema change:
 *   npm run db:diff -- --target tenant --name add_pharmacy
 * Applies existing migrations to a scratch database, diffs it against
 * schema.prisma and writes prisma/<target>/migrations/<n>_<name>/migration.sql.
 * Review the SQL: keep it backward compatible (add, then move data, remove later).
 */
import "./_env";
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createDatabaseIfMissing, dropDatabaseIfExists, loadMigrations, migrateDatabase, withDatabase } from "@/shared/db/migrator";
import { arg } from "./_cli";

// Objects created by hand-written SQL that Prisma does not know; never drop them.
const RAW_OBJECTS = ["branch_single_default", "department_single_default", "client_domain_single_primary", "patient_name_trgm", "staff_branch_staff_fkey", "staff_branch_branch_fkey"];

async function main() {
  const target = arg("target");
  const name = arg("name");
  if (target !== "tenant" && target !== "control") throw new Error("--target tenant|control");
  if (!name || !/^[a-z0-9_]+$/.test(name)) throw new Error("--name snake_case_name");
  const admin = process.env.TENANT_DATABASE_ADMIN_URL!;
  const scratch = `setu_diff_${Date.now()}`;
  const dir = path.resolve("prisma", target, "migrations");
  await createDatabaseIfMissing(admin, scratch);
  try {
    await migrateDatabase(withDatabase(admin, scratch), await loadMigrations(dir));
    const sql = execFileSync(
      process.platform === "win32" ? "npx.cmd" : "npx",
      ["prisma", "migrate", "diff", "--config", `prisma/${target}/prisma.config.ts`, "--from-config-datasource", "--to-schema", `prisma/${target}/schema.prisma`, "--script"],
      { env: { ...process.env, PRISMA_DIFF_URL: withDatabase(admin, scratch) }, encoding: "utf8", shell: process.platform === "win32" }, // fixed args only, no user input

    );
    const kept = sql
      .split(/;\s*\n/)
      .filter((stmt) => !RAW_OBJECTS.some((o) => new RegExp(`DROP (INDEX|CONSTRAINT)[^;]*"?${o}"?`).test(stmt)))
      // Never touch the migration runner's own bookkeeping table.
      .filter((stmt) => !stmt.includes("_setu_migrations"))
      .join(";\n");
    if (!kept.trim() || /^-- This is an empty migration/m.test(kept)) {
      console.log("No schema changes.");
      return;
    }
    const n = String(readdirSync(dir).length + 1).padStart(4, "0");
    const folder = path.join(dir, `${n}_${name}`);
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, "migration.sql"), kept.trim() + "\n");
    console.log(`Wrote ${folder}/migration.sql — review it before committing.`);
  } finally {
    await dropDatabaseIfExists(admin, scratch);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
