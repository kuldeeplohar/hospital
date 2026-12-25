/**
 * Restore drill: npm run tenant:restore -- --from .data/exports/x.zip --db setu_restore_x [--attach-client slug]
 * Always restores into a NEW database. With --attach-client the client is
 * switched to the restored database (after you have checked it).
 */
import "./_env";
import { readFileSync } from "node:fs";
import { createControlRepositories } from "@/modules/platform/repositories/control.prisma.repository";
import { controlDb } from "@/shared/db/control";
import { restoreExport } from "@/shared/db/restore";
import { withDatabase } from "@/shared/db/migrator";
import { encrypt, keyRing } from "@/shared/crypto";
import { arg } from "./_cli";

async function main() {
  const from = arg("from");
  const db = arg("db");
  if (!from || !db) throw new Error("Pass --from <zip> --db <new_database_name>");
  const admin = process.env.TENANT_DATABASE_ADMIN_URL!;
  const res = await restoreExport(admin, new Uint8Array(readFileSync(from)), db);
  console.log(`Restored ${res.rows} rows in ${res.tables} tables into ${db}.`);
  if (res.mismatches.length) {
    console.error("Row count mismatches:\n" + res.mismatches.join("\n"));
    process.exit(1);
  }
  const attach = arg("attach-client");
  if (attach) {
    const repos = createControlRepositories(controlDb());
    const client = await repos.clients.findBySlug(attach);
    if (!client) throw new Error("Client not found");
    await controlDb().client.update({ where: { id: client.id }, data: { dbUrlEncrypted: encrypt(withDatabase(admin, db), keyRing()), dbName: db } });
    await repos.audit.append({ actorId: "system:cli", action: "client.restore", entity: "Client", entityId: client.id, after: { db } });
    console.log(`Client ${attach} now uses ${db}.`);
  }
  await controlDb().$disconnect();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
