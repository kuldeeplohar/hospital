/**
 * Creates a client with its own database.
 *   npm run tenant:create -- --slug city-clinic --name "City Clinic" --type SMALL_CLINIC \
 *     --owner-name "Dr Asha" --owner-email owner@example.com
 * The owner's first password is read from the OWNER_PASSWORD environment variable.
 */
import "./_env";
import { createClientSchema } from "@/modules/platform/schemas/client.schemas";
import { controlContainer } from "@/shared/control-container";
import { tenantPools } from "@/shared/db/tenant";
import { arg, cliActor } from "./_cli";

async function main() {
  const parsed = createClientSchema.safeParse({
    slug: arg("slug"),
    name: arg("name"),
    type: arg("type", "SMALL_CLINIC"),
    renewalDate: arg("renewal"),
    ownerName: arg("owner-name"),
    ownerEmail: arg("owner-email"),
    ownerPassword: process.env.OWNER_PASSWORD,
  });
  if (!parsed.success) {
    for (const issue of parsed.error.issues) console.error(`  ${issue.path.join(".")}: ${issue.message}`);
    process.exit(2);
  }
  const client = await controlContainer().clients.create(cliActor, parsed.data);
  console.log(`Created client ${client.slug} (${client.type}) with database ${client.dbName}`);
  await tenantPools().closeAll();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
