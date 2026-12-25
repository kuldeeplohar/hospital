/**
 * Resets a sales demo client to fresh invented data:
 *   npm run demo:reset -- --client demo-small
 * Only clients whose short name starts with "demo-" can be reset.
 */
import "./_env";
import { execFileSync } from "node:child_process";
import { createControlRepositories } from "@/modules/platform/repositories/control.prisma.repository";
import { controlDb } from "@/shared/db/control";
import { dropDatabaseIfExists } from "@/shared/db/migrator";
import { arg } from "./_cli";

async function main() {
  const slug = arg("client");
  if (!slug || !slug.startsWith("demo-")) throw new Error("Pass --client demo-<name>; only demo clients can be reset.");
  const repos = createControlRepositories(controlDb());
  const client = await repos.clients.findBySlug(slug);
  if (!client) throw new Error("Client not found");
  await dropDatabaseIfExists(process.env.TENANT_DATABASE_ADMIN_URL!, client.dbName);
  await controlDb().client.delete({ where: { id: client.id } });
  await repos.audit.append({ actorId: "system:cli", action: "demo.reset", entity: "Client", entityId: client.id, after: { slug } });
  await controlDb().$disconnect();
  // Re-create all demo clients that are missing, with fresh data.
  execFileSync(process.execPath, ["--conditions=react-server", "--import", "tsx", "scripts/seed-demo.ts"], { stdio: "inherit" });
  console.log(`Demo client ${slug} reset.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
