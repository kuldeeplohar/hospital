/**
 * Demo seed: one super admin and three demo clients (small clinic, large
 * clinic, hospital) with staff for each role and invented patient data.
 * All names and numbers are invented. Never run against production.
 *
 * Demo password for every demo account: DEMO_PASSWORD env, default below
 * (demo-only, documented in README).
 */
import "./_env";
import { DEFAULT_ROLES, type ClientType } from "@/modules/registry";
import { identityService } from "@/shared/auth/identity";
import { controlContainer } from "@/shared/control-container";
import { createTenantContainer } from "@/shared/container";
import { decrypt, keyRing } from "@/shared/crypto";
import { controlDb } from "@/shared/db/control";
import { tenantPools } from "@/shared/db/tenant";
import { systemActor } from "@/modules/core/domain/types";
import { cliActor } from "./_cli";
import { seedClinicDemoData } from "./demo-data";

export const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? "Setu-Demo-2026!";

const DEMO_CLIENTS: { slug: string; name: string; type: ClientType }[] = [
  { slug: "demo-small", name: "Sharma Family Clinic (Demo)", type: "SMALL_CLINIC" },
  { slug: "demo-large", name: "Sunrise Multispeciality Clinic (Demo)", type: "LARGE_CLINIC" },
  { slug: "demo-hospital", name: "Ganga Care Hospital (Demo)", type: "HOSPITAL" },
];

async function main() {
  if (process.env.NODE_ENV === "production" && !process.argv.includes("--force-demo")) {
    throw new Error("Refusing to seed demo data in production (pass --force-demo for the sales demo server).");
  }
  const container = controlContainer();
  const superAdmin = await identityService.ensureUser({ email: "superadmin@clinicsetu.test", name: "Platform Admin", password: DEMO_PASSWORD });
  await container.repos.users.setPlatformRole(superAdmin.userId, "SUPER_ADMIN");
  console.log("Super admin: superadmin@clinicsetu.test");

  for (const demo of DEMO_CLIENTS) {
    let client = await container.repos.clients.findBySlug(demo.slug);
    if (!client) {
      await container.clients.create(cliActor, {
        slug: demo.slug, name: demo.name, type: demo.type, renewalDate: undefined,
        ownerName: "Demo Owner", ownerEmail: `owner@${demo.slug}.test`, ownerPassword: DEMO_PASSWORD,
      });
      client = await container.repos.clients.findBySlug(demo.slug);
    }
    if (!client) throw new Error("client not created");
    const db = tenantPools().get(client.id, decrypt(client.dbUrlEncrypted, keyRing()));
    const tenant = createTenantContainer(db, {
      staffIdentity: {
        ensureUser: identityService.ensureUser,
        setMembership: async (userId, status, isOwner) => {
          await container.repos.memberships.upsert(userId, client!.id, { status, isOwner });
        },
      },
    });
    const branch = await tenant.repos.branches.defaultBranch();
    const actor = { ...systemActor("demo-seed", branch.id), permissions: new Set<string>(["*"]) };
    const roles = await tenant.repos.roles.list();
    // Demo clients only: keep system roles in step with the current defaults (new modules add permissions).
    for (const role of DEFAULT_ROLES) {
      const row = roles.find((r) => r.key === role.key);
      if (row && row.isSystem && [...role.permissions].sort().join() !== [...row.permissions].sort().join()) await tenant.repos.roles.update(row.id, row.version, { permissions: [...role.permissions] });
    }
    for (const role of DEFAULT_ROLES) {
      if (role.key === "owner") continue;
      const email = `${role.key}@${demo.slug}.test`;
      const { userId } = await identityService.ensureUser({ email, name: `Demo ${role.name}`, password: DEMO_PASSWORD });
      if (await tenant.repos.staff.findByUserId(userId)) continue;
      const roleRow = roles.find((r) => r.key === role.key)!;
      await tenant.staff.create(actor, { name: `Demo ${role.name}`, email, phone: undefined, password: DEMO_PASSWORD, roleIds: [roleRow.id], departmentId: undefined });
    }
    await seedClinicDemoData(tenant, demo.type, actor);
    console.log(`Client ${demo.slug}: owner@${demo.slug}.test, reception@${demo.slug}.test, doctor@${demo.slug}.test …`);
  }
  await tenantPools().closeAll();
  await controlDb().$disconnect();
  console.log("Demo seed complete. Password: value of DEMO_PASSWORD (see README).");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
