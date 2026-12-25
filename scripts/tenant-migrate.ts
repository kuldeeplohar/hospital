/**
 * Applies tenant migrations to every client database (or one with --client).
 * Resumable: already-applied migrations are skipped, failures do not stop the
 * other clients, and a report is printed at the end. Exit code 1 if any failed.
 */
import "./_env";
import { createControlRepositories } from "@/modules/platform/repositories/control.prisma.repository";
import { decrypt, keyRing } from "@/shared/crypto";
import { controlDb } from "@/shared/db/control";
import { TENANT_MIGRATIONS_DIR, loadMigrations, migrateDatabase } from "@/shared/db/migrator";
import { arg } from "./_cli";

async function main() {
  const repos = createControlRepositories(controlDb());
  const db = controlDb();
  const only = arg("client");
  const migrations = await loadMigrations(TENANT_MIGRATIONS_DIR);
  const latest = migrations.at(-1)?.name ?? "none";
  const clients = (await repos.clients.listAll()).filter((c) => !only || c.slug === only);
  const report: { slug: string; status: string; applied: string; error?: string }[] = [];
  for (const c of clients) {
    const run = await db.tenantMigrationRun.create({ data: { clientId: c.id, migration: latest, status: "RUNNING" } });
    try {
      const res = await migrateDatabase(decrypt(c.dbUrlEncrypted, keyRing()), migrations);
      await repos.clients.setSchemaVersion(c.id, latest);
      await db.tenantMigrationRun.update({ where: { id: run.id }, data: { status: "DONE", finishedAt: new Date() } });
      report.push({ slug: c.slug, status: "ok", applied: res.applied.join(" ") || "-" });
    } catch (err) {
      const message = (err as Error).message.slice(0, 300);
      await db.tenantMigrationRun.update({ where: { id: run.id }, data: { status: "FAILED", error: message, finishedAt: new Date() } });
      report.push({ slug: c.slug, status: "FAILED", applied: "-", error: message });
    }
  }
  console.table(report);
  console.log(`Latest migration: ${latest}. Clients: ${report.length}. Failed: ${report.filter((r) => r.status !== "ok").length}.`);
  await db.$disconnect();
  if (report.some((r) => r.status !== "ok")) process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
