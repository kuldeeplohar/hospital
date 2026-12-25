import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { createTenantContainer } from "@/shared/container";
import { actorWith, createTestTenant, type TestTenant } from "@/test/db";
import { ALL_PERMISSIONS } from "@/modules/registry";

let t: TestTenant;
const memberships = new Map<string, string>();

beforeAll(async () => {
  t = await createTestTenant("staff");
});
afterAll(async () => t?.drop());

function container() {
  return createTenantContainer(t.db, {
    staffIdentity: {
      ensureUser: async ({ email }) => ({ userId: `user-${email}`, created: true }),
      setMembership: async (userId, status) => {
        memberships.set(userId, status);
      },
    },
  });
}

describe("staff and roles", () => {
  it("owner creates staff; one person may hold several roles", async () => {
    const c = container();
    const roles = await c.staff.listRoles();
    const ids = roles.filter((r) => ["reception", "nurse"].includes(r.key)).map((r) => r.id);
    const s = await c.staff.create(t.actor, { name: "Meena", email: "meena@x.test", password: "Strong-pass-123", roleIds: ids, phone: undefined, departmentId: undefined });
    expect(s.roles).toHaveLength(2);
    expect(memberships.get("user-meena@x.test")).toBe("ACTIVE");
    const withPerms = await c.repos.staff.findByUserId("user-meena@x.test");
    expect(withPerms?.permissions).toContain("nursing.chart");
    expect(withPerms?.permissions).toContain("opd.token.create");
  });

  it("an admin cannot grant the owner role or permissions they do not hold", async () => {
    const c = container();
    const roles = await c.staff.listRoles();
    const admin = actorWith(t.actor, roles.find((r) => r.key === "admin")!.permissions);
    await expect(
      c.staff.create(admin, { name: "Ravi", email: "ravi@x.test", password: "Strong-pass-123", roleIds: [roles.find((r) => r.key === "owner")!.id], phone: undefined, departmentId: undefined }),
    ).rejects.toMatchObject({ code: "CANNOT_GRANT_OWNER" });
    await expect(
      c.staff.create(admin, { name: "Ravi", email: "ravi@x.test", password: "Strong-pass-123", roleIds: [roles.find((r) => r.key === "doctor")!.id], phone: undefined, departmentId: undefined }),
    ).rejects.toMatchObject({ code: "CANNOT_GRANT" });
  });

  it("the last owner cannot be removed", async () => {
    const c = container();
    const roles = await c.staff.listRoles();
    const owner = await c.staff.create(t.actor, { name: "Owner One", email: "o1@x.test", password: "Strong-pass-123", roleIds: [roles.find((r) => r.key === "owner")!.id], phone: undefined, departmentId: undefined });
    const ownerActor = actorWith(t.actor, ALL_PERMISSIONS, { id: randomUUID() });
    await expect(
      c.staff.update(ownerActor, { staffId: owner.id, version: owner.version, name: owner.name, phone: undefined, roleIds: [roles.find((r) => r.key === "reception")!.id], active: true, reason: undefined }),
    ).rejects.toMatchObject({ code: "LAST_OWNER" });
  });

  it("custom roles: unknown permissions rejected, owner role locked", async () => {
    const c = container();
    await expect(c.staff.saveRole(t.actor, { name: "Weird", permissions: ["patient.view", "rocket.launch"], roleId: undefined, version: undefined })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const role = await c.staff.saveRole(t.actor, { name: "Front desk lite", permissions: ["patient.view"], roleId: undefined, version: undefined });
    expect(role.isSystem).toBe(false);
    const owner = (await c.staff.listRoles()).find((r) => r.key === "owner")!;
    await expect(c.staff.saveRole(t.actor, { roleId: owner.id, version: owner.version, name: "Owner", permissions: [] })).rejects.toMatchObject({ code: "OWNER_ROLE_LOCKED" });
  });

  it("every staff change is in the audit log", async () => {
    const page = await t.c.repos.audit.list({ entity: "Staff", limit: 50 });
    expect(page.items.length).toBeGreaterThan(0);
  });
});
