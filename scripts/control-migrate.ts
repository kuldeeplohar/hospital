/** Creates the control database if needed and applies its migrations. */
import "./_env";
import { CONTROL_MIGRATIONS_DIR, createDatabaseIfMissing, loadMigrations, migrateDatabase } from "@/shared/db/migrator";
import { loadEnv } from "@/shared/env";

async function main() {
  const e = loadEnv();
  const dbName = new URL(e.CONTROL_DATABASE_URL).pathname.replace(/^\//, "");
  const created = await createDatabaseIfMissing(e.TENANT_DATABASE_ADMIN_URL, dbName);
  if (created) console.log(`Created control database ${dbName}`);
  const result = await migrateDatabase(e.CONTROL_DATABASE_URL, await loadMigrations(CONTROL_MIGRATIONS_DIR));
  console.log(`Control migrations applied: ${result.applied.join(", ") || "none"}; already applied: ${result.skipped.length}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
