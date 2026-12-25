/**
 * Checks every client database: reachable, migrations up to date, append-only
 * audit trigger present, and row counts readable. Use before and after backups.
 */
import "./_env";
import pg from "pg";
import { createControlRepositories } from "@/modules/platform/repositories/control.prisma.repository";
import { decrypt, keyRing } from "@/shared/crypto";
import { controlDb } from "@/shared/db/control";
import { TENANT_MIGRATIONS_DIR, loadMigrations } from "@/shared/db/migrator";

async function main() {
  const latest = (await loadMigrations(TENANT_MIGRATIONS_DIR)).at(-1)?.name;
  const clients = await createControlRepositories(controlDb()).clients.listAll();
  const report: Record<string, unknown>[] = [];
  for (const c of clients) {
    const client = new pg.Client({ connectionString: decrypt(c.dbUrlEncrypted, keyRing()) });
    try {
      await client.connect();
      const mig = await client.query<{ name: string }>(`SELECT name FROM "_setu_migrations" ORDER BY name DESC LIMIT 1`);
      const trig = await client.query(`SELECT 1 FROM pg_trigger WHERE tgname = 'audit_log_append_only'`);
      const counts = await client.query<{ patients: string; invoices: string; audit: string }>(
        `SELECT (SELECT count(*) FROM "Patient") AS patients, (SELECT count(*) FROM "Invoice") AS invoices, (SELECT count(*) FROM "AuditLog") AS audit`,
      );
      const current = mig.rows[0]?.name;
      report.push({
        client: c.slug, reachable: "yes", migration: current === latest ? "latest" : `behind (${current})`,
        auditTrigger: trig.rowCount ? "yes" : "MISSING", patients: counts.rows[0]?.patients, invoices: counts.rows[0]?.invoices, audit: counts.rows[0]?.audit,
      });
    } catch (err) {
      report.push({ client: c.slug, reachable: "NO", error: (err as Error).message.slice(0, 120) });
    } finally {
      await client.end().catch(() => undefined);
    }
  }
  console.table(report);
  await controlDb().$disconnect();
  if (report.some((r) => r.reachable !== "yes" || r.auditTrigger === "MISSING" || String(r.migration).startsWith("behind"))) process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
