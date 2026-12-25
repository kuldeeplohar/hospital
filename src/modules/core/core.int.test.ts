import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestTenant, type TestTenant } from "@/test/db";

let a: TestTenant;
let b: TestTenant;

beforeAll(async () => {
  [a, b] = await Promise.all([createTestTenant("a"), createTestTenant("b")]);
});
afterAll(async () => {
  await Promise.all([a?.drop(), b?.drop()]);
});

describe("tenant database foundation", () => {
  it("seeds exactly one default branch and department, idempotently", async () => {
    await a.c.setup.seedDefaults({ clinicName: "Again" });
    const branches = await a.c.repos.branches.list();
    expect(branches.filter((x) => x.isDefault)).toHaveLength(1);
    const depts = await a.c.repos.branches.departments();
    expect(depts.filter((d) => d.isDefault)).toHaveLength(1);
    expect((await a.c.repos.roles.list()).map((r) => r.key)).toEqual(expect.arrayContaining(["owner", "admin", "doctor", "reception", "nurse", "lab", "pharmacy", "accounts"]));
  });

  it("audit log is append-only in the database", async () => {
    await a.c.repos.audit.append(a.actor, { action: "test.write", entity: "Test", after: { x: 1 } });
    await expect(a.db.$executeRawUnsafe(`UPDATE "AuditLog" SET action = 'tampered'`)).rejects.toThrow(/SETU_IMMUTABLE/);
    await expect(a.db.$executeRawUnsafe(`DELETE FROM "AuditLog"`)).rejects.toThrow(/SETU_IMMUTABLE/);
  });

  it("counters are atomic under 50 parallel requests (never max + 1)", async () => {
    const values = await Promise.all(Array.from({ length: 50 }, () => a.c.repos.counters.next("uhid", "2026")));
    expect(new Set(values).size).toBe(50);
    expect(Math.max(...values)).toBe(50);
  });

  it("idempotency key: two concurrent claims, exactly one first-time", async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, () => a.c.uow.run((r) => r.idempotency.claim("payment", "key-123456789012345", a.actor.id))),
    );
    expect(results.filter((r) => r.firstTime)).toHaveLength(1);
  });

  it("client databases are separate: data in A is not visible in B", async () => {
    await a.c.settings.set(a.actor, "clinic.profile", { displayName: "Clinic A only" }, (await a.c.settings.get("clinic.profile"))._version);
    expect((await a.c.settings.get("clinic.profile")).displayName).toBe("Clinic A only");
    expect((await b.c.settings.get("clinic.profile")).displayName).toBe("Test Clinic");
    const auditB = await b.c.repos.audit.list({ limit: 100 });
    expect(auditB.items.some((x) => x.action === "test.write")).toBe(false);
  });

  it("settings use optimistic locking", async () => {
    const current = await a.c.settings.get("opd.options");
    await a.c.settings.set(a.actor, "opd.options", { ...stripVersion(current), noShowAfterMinutes: 60 }, current._version);
    await expect(a.c.settings.set(a.actor, "opd.options", { ...stripVersion(current), noShowAfterMinutes: 90 }, current._version)).rejects.toMatchObject({ code: "STALE_VERSION" });
  });

  it("settings validation rejects bad values server-side", async () => {
    const current = await a.c.settings.get("clinic.profile");
    await expect(a.c.settings.set(a.actor, "clinic.profile", { displayName: "X", gstin: "27AAPFU0939F1ZW" }, current._version)).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });
});

function stripVersion<T extends { _version: number }>(v: T): Omit<T, "_version"> {
  const { _version, ...rest } = v;
  return rest;
}
