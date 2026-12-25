import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestTenant, type TestTenant } from "@/test/db";
import { newKey } from "@/test/keys";
import type { RegisterPatientInput } from "./schemas/patient.schemas";

let t: TestTenant;
beforeAll(async () => {
  t = await createTestTenant("pat");
});
afterAll(async () => t?.drop());

const base = (o: Partial<RegisterPatientInput> = {}): RegisterPatientInput => ({
  name: "Sunita Devi", gender: "FEMALE", dob: "1985-01-15", ageYears: undefined, phone: "+919812345678", phoneMissingReason: undefined,
  email: undefined, address: undefined, city: undefined, pincode: undefined, bloodGroup: undefined, abhaNumber: undefined,
  guardianName: undefined, guardianRelation: undefined, notes: undefined, familyOfPatientId: undefined, familyRelation: undefined,
  allergies: [], acknowledgedWarnings: [], idempotencyKey: newKey(), ...o,
});

describe("patients", () => {
  it("UHIDs come from an atomic counter and are unique", async () => {
    const ps = await Promise.all(Array.from({ length: 15 }, (_, i) => t.c.patients.register(t.actor, base({ name: `Family Member ${i}`, phone: "+919800000001", acknowledgedWarnings: [{ code: "DUPLICATE_SUSPECT", reason: "family" }] }))));
    expect(new Set(ps.map((p) => p.uhid)).size).toBe(15);
  });

  it("one phone can belong to several patients; similar name on same phone warns", async () => {
    await t.c.patients.register(t.actor, base());
    await expect(t.c.patients.register(t.actor, base({ name: "Sunita Devi" }))).rejects.toMatchObject({ code: "WARNINGS_REQUIRE_REASON" });
    // a different family member on the same phone is fine without warning
    await expect(t.c.patients.register(t.actor, base({ name: "Mohan Lal", gender: "MALE" }))).resolves.toBeTruthy();
  });

  it("a child without a guardian warns", async () => {
    await expect(t.c.patients.register(t.actor, base({ name: "Baby Riya", dob: undefined, ageYears: 4, phone: "+919811111111" }))).rejects.toMatchObject({ code: "WARNINGS_REQUIRE_REASON" });
    const kid = await t.c.patients.register(t.actor, base({ name: "Baby Riya", dob: undefined, ageYears: 4, phone: "+919811111111", guardianName: "Meena", guardianRelation: "Mother" }));
    expect(kid.dobEstimated).toBe(true);
  });

  it("emergency: unknown patient registered with no details, completed later", async () => {
    const u = await t.c.patients.registerUnknown(t.actor, { gender: "MALE", approxAgeYears: 40, description: "brought by ambulance", idempotencyKey: newKey() });
    expect(u.isUnknown).toBe(true);
    const done = await t.c.patients.update(t.actor, { patientId: u.id, version: u.version, name: "Suresh Yadav", gender: "MALE", dob: undefined, ageYears: 40, phone: "+919822222222", phoneMissingReason: undefined, email: undefined, address: undefined, city: undefined, pincode: undefined, bloodGroup: undefined, abhaNumber: undefined, guardianName: undefined, guardianRelation: undefined, notes: undefined, acknowledgedWarnings: [], reason: "identified" });
    expect(done.isUnknown).toBe(false);
    expect(done.uhid).toBe(u.uhid);
  });

  it("merge keeps both records, is audited, and history follows the target", async () => {
    const a = await t.c.patients.register(t.actor, base({ name: "Kamla Bai", phone: "+919833333333" }));
    const b = await t.c.patients.register(t.actor, base({ name: "Kamla Bai", phone: "+919833333333", acknowledgedWarnings: [{ code: "DUPLICATE_SUSPECT", reason: "will merge" }] }));
    await t.c.patients.addAllergy(t.actor, { patientId: b.id, allergen: "Penicillin", severity: "SEVERE" });
    await t.c.patients.merge(t.actor, { sourceId: b.id, targetId: a.id, reason: "same person registered twice" });
    expect((await t.c.patients.historyIds(a.id)).sort()).toEqual([a.id, b.id].sort());
    expect((await t.c.repos.patients.activeAllergies(a.id)).map((x) => x.allergen)).toContain("Penicillin");
    await expect(t.c.patients.merge(t.actor, { sourceId: a.id, targetId: b.id, reason: "loop" })).rejects.toMatchObject({ code: "TARGET_MERGED" });
    const audit = await t.c.repos.audit.list({ entity: "Patient", entityId: a.id, limit: 10 });
    expect(audit.items.some((x) => x.action === "patient.merge")).toBe(true);
  });

  it("search by name, UHID and phone (server-side, paginated)", async () => {
    const p = await t.c.patients.register(t.actor, base({ name: "Ganesh Prasad", phone: "+919844444444" }));
    expect((await t.c.patients.search({ q: "ganesh", limit: 10 })).items.map((x) => x.id)).toContain(p.id);
    expect((await t.c.patients.search({ q: p.uhid, limit: 10 })).items[0]?.id).toBe(p.id);
    expect((await t.c.patients.search({ q: "9844444444", limit: 10 })).items.map((x) => x.id)).toContain(p.id);
    const page1 = await t.c.patients.search({ limit: 5 });
    const page2 = await t.c.patients.search({ limit: 5, cursor: page1.nextCursor! });
    expect(page1.items.map((x) => x.id)).not.toEqual(expect.arrayContaining(page2.items.map((x) => x.id)));
  });

  it("database rejects a patient with neither phone nor reason (bypassing the service)", async () => {
    await expect(
      t.db.patient.create({ data: { branchId: t.branchId, uhid: "X-1", name: "No Phone", nameSearch: "no phone", createdBy: "test" } }),
    ).rejects.toThrow();
  });
});
