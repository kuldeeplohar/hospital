/** Writes a full ZIP export of one client: npm run tenant:export -- --client <slug> [--out dir] */
import "./_env";
import { createWriteStream, mkdirSync } from "node:fs";
import path from "node:path";
import { createControlRepositories } from "@/modules/platform/repositories/control.prisma.repository";
import { createTenantContainer } from "@/shared/container";
import { decrypt, keyRing } from "@/shared/crypto";
import { controlDb } from "@/shared/db/control";
import { tenantPools } from "@/shared/db/tenant";
import { istDate } from "@/shared/dates";
import { ZipWriter } from "@/shared/zip";
import { arg } from "./_cli";

async function main() {
  const slug = arg("client");
  if (!slug) throw new Error("Pass --client <slug>");
  const client = await createControlRepositories(controlDb()).clients.findBySlug(slug);
  if (!client) throw new Error("Client not found");
  const outDir = arg("out", ".data/exports")!;
  mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, `${slug}-export-${istDate()}.zip`);
  const out = createWriteStream(file);
  const zip = new ZipWriter((chunk) => new Promise<void>((resolve, reject) => out.write(chunk, (e) => (e ? reject(e) : resolve()))));
  const db = tenantPools().get(client.id, decrypt(client.dbUrlEncrypted, keyRing()));
  const manifest = await createTenantContainer(db).exports.write((n, c) => zip.add(n, c), { clientSlug: slug, schemaVersion: client.schemaVersion });
  await zip.finish();
  await new Promise<void>((r) => out.end(r));
  console.log(`Wrote ${file} (${manifest.length} tables, ${manifest.reduce((a, m) => a + m.rows, 0)} rows)`);
  await tenantPools().closeAll();
  await controlDb().$disconnect();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
