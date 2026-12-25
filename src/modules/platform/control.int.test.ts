import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createControlRepositories } from "./repositories/control.prisma.repository";
import { ClientService, type PlatformActor, type TenantProvisionerPort } from "./services/client.service";
import { createTestControl } from "@/test/db";
import { MODULE_KEYS } from "@/modules/registry";

let control: Awaited<ReturnType<typeof createTestControl>>;
const actor: PlatformActor = { userId: "sa", name: "SA", platformRole: "SUPER_ADMIN", ip: null, requestId: "t" };

beforeAll(async () => {
  control = await createTestControl();
});
afterAll(async () => control?.drop());

const fakeProvisioner: TenantProvisionerPort = {
  provision: async (slug) => ({ dbName: `setu_t_${slug.replace(/-/g, "_")}`, dbUrlEncrypted: "v1:x:y:z", schemaVersion: "0002" }),
  seed: async () => undefined,
  rootHostname: () => "localhost",
};

describe("clients, modules and memberships (control database)", () => {
  it("three client types get different modules; hostname maps to exactly one client", async () => {
    const repos = createControlRepositories(control.db);
    await control.db.user.createMany({ data: ["a", "b", "c", "d"].map((x) => ({ id: `u-${x}`, name: x, email: `${x}@t.test` })) });
    const svc = new ClientService(repos, fakeProvisioner, { ensureUser: async ({ email }) => ({ userId: `u-${email[0]}`, created: false }) });
    const small = await svc.create(actor, { name: "Small", slug: "small-one", type: "SMALL_CLINIC", renewalDate: undefined, ownerName: "Ann", ownerEmail: "a@t.test", ownerPassword: "x" });
    const hosp = await svc.create(actor, { name: "Hosp", slug: "hosp-one", type: "HOSPITAL", renewalDate: undefined, ownerName: "Bob", ownerEmail: "b@t.test", ownerPassword: "x" });
    const s = await svc.get(small.id);
    const h = await svc.get(hosp.id);
    expect(s.enabledModules).not.toContain("ipd");
    expect(h.enabledModules).toContain("ipd");
    expect((await repos.clients.findByHostname("small-one.localhost"))?.id).toBe(small.id);
    expect(await repos.clients.findByHostname("nope.localhost")).toBeNull();
    // Owner membership only for its own client
    expect(await repos.memberships.find("u-a", small.id)).not.toBeNull();
    expect(await repos.memberships.find("u-a", hosp.id)).toBeNull();
  });

  it("module switches respect dependencies and always-on; type change keeps data and resets switches", async () => {
    const repos = createControlRepositories(control.db);
    const svc = new ClientService(repos, fakeProvisioner, { ensureUser: async () => ({ userId: "u-c", created: false }) });
    const c = await svc.create(actor, { name: "Mid", slug: "mid-one", type: "SMALL_CLINIC", renewalDate: undefined, ownerName: "Cat", ownerEmail: "c@t.test", ownerPassword: "x" });
    await expect(svc.setModule(actor, { clientId: c.id, moduleKey: "nursing", enabled: true })).rejects.toMatchObject({ code: "MODULE_DEPENDENCY" });
    await expect(svc.setModule(actor, { clientId: c.id, moduleKey: "patients", enabled: false })).rejects.toMatchObject({ code: "MODULE_DEPENDENTS" });
    await expect(svc.setModule(actor, { clientId: c.id, moduleKey: "auth", enabled: false })).rejects.toMatchObject({ code: "MODULE_ALWAYS_ON" });
    const enabled = await svc.setModule(actor, { clientId: c.id, moduleKey: "pharmacy", enabled: true });
    expect(enabled).toContain("pharmacy");
    const before = await svc.get(c.id);
    await svc.update(actor, { clientId: c.id, version: before.version, name: "Mid", type: "HOSPITAL", plan: "pro", renewalDate: undefined, noticeDays: 15, status: "ACTIVE", reason: "upgrade" });
    const after = await svc.get(c.id);
    expect(after.type).toBe("HOSPITAL");
    expect(after.enabledModules).toContain("ipd");
    expect(after.enabledModules).not.toContain("extensions");
    expect((await repos.clients.listModules(c.id)).length).toBe(MODULE_KEYS.length);
  });

  it("only a super admin may manage clients", async () => {
    const repos = createControlRepositories(control.db);
    const svc = new ClientService(repos, fakeProvisioner, { ensureUser: async () => ({ userId: "u-d", created: false }) });
    await expect(svc.create({ ...actor, platformRole: "SUPPORT" }, { name: "X", slug: "x-one", type: "SMALL_CLINIC", renewalDate: undefined, ownerName: "Dee", ownerEmail: "d@t.test", ownerPassword: "x" })).rejects.toMatchObject({ code: "SUPER_ADMIN_ONLY" });
  });

  it("support access needs an approved, unexpired grant", async () => {
    const repos = createControlRepositories(control.db);
    const client = (await repos.clients.listAll())[0]!;
    expect(await repos.support.activeGrant(client.id, "u-d", new Date())).toBeNull();
    const g = await repos.support.request(client.id, "u-d", "debugging bill print");
    expect(await repos.support.activeGrant(client.id, "u-d", new Date())).toBeNull();
    await repos.support.approve(g.id, client.id, "u-a", new Date(Date.now() + 3_600_000));
    expect(await repos.support.activeGrant(client.id, "u-d", new Date())).not.toBeNull();
    expect(await repos.support.activeGrant(client.id, "u-d", new Date(Date.now() + 2 * 3_600_000))).toBeNull();
  });

  it("platform audit log is append-only", async () => {
    await expect(control.db.$executeRawUnsafe(`DELETE FROM "PlatformAuditLog"`)).rejects.toThrow(/SETU_IMMUTABLE/);
  });
});
