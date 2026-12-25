import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BranchService } from "@/modules/core/services/branch.service";
import { createTestTenant, type TestTenant } from "@/test/db";
import { makeDoctor, makePatient } from "@/test/fixtures";
import { newKey } from "@/test/keys";

let t: TestTenant;
let branchB: string;
const scoped = (branchId: string, extra: string[] = []) => ({ ...t.actor, branchId, branchScoped: true, roleKeys: ["owner"], permissions: new Set([...t.actor.permissions].filter((p) => p !== "branch.manage" || extra.includes(p))) });

beforeAll(async () => {
  t = await createTestTenant("branch");
  branchB = (await t.c.branches.create(t.actor, { code: "B2", name: "Second Branch" })).id;
});
afterAll(async () => t?.drop());

describe("Branch permissions", () => {
  it("a staff member may work only in the home branch plus assigned branches; branch managers in all", async () => {
    const staffId = (await t.db.staff.create({ data: { userId: `u-${newKey()}`, name: "Branch Tester", email: "b@example.test", branchId: t.branchId, createdBy: "test" } })).id;
    const noManage = new Set(["patient.view"]);
    let allowed = await t.c.branches.allowedFor({ staffId, homeBranchId: t.branchId, permissions: noManage });
    expect(allowed.map((b) => b.id)).toEqual([t.branchId]);
    // A forged cookie for branch B falls back to the home branch.
    expect(BranchService.pick(branchB, allowed, t.branchId)).toBe(t.branchId);
    await t.c.branches.setStaffBranches(t.actor, { staffId, homeBranchId: t.branchId, branchIds: [branchB] });
    allowed = await t.c.branches.allowedFor({ staffId, homeBranchId: t.branchId, permissions: noManage });
    expect(allowed.map((b) => b.id).sort()).toEqual([t.branchId, branchB].sort());
    expect(BranchService.pick(branchB, allowed, t.branchId)).toBe(branchB);
    await expect(t.c.branches.setStaffBranches(t.actor, { staffId, homeBranchId: t.branchId, branchIds: ["00000000-0000-4000-8000-000000000000"] })).rejects.toMatchObject({ code: "NOT_FOUND" });
    const managers = await t.c.branches.allowedFor({ staffId, homeBranchId: t.branchId, permissions: new Set(["branch.manage"]) });
    expect(managers.length).toBe(2);
    await expect(t.c.branches.create(t.actor, { code: "B2", name: "Duplicate" })).rejects.toMatchObject({ code: "BRANCH_EXISTS" });
  });

  it("bills of another branch cannot be finalised, paid, refunded or listed from this branch", async () => {
    const doctor = await makeDoctor(t, { fee: 30000 });
    const p = await makePatient(t, "Branch Bill");
    const tok = await t.c.opd.createWalkInToken(t.actor, { patientId: p.id, doctorId: doctor.id, priority: "NORMAL", idempotencyKey: newKey() });
    const draft = await t.c.billing.createDraft(t.actor, { patientId: p.id, encounterId: tok.encounterId, idempotencyKey: newKey() });
    const inB = scoped(branchB);
    await expect(t.c.billing.finalize(inB, { invoiceId: draft.id, version: draft.version, acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "NOT_FOUND" });
    const inA = scoped(t.branchId);
    const fin = await t.c.billing.finalize(inA, { invoiceId: draft.id, version: draft.version, acknowledgedWarnings: [] });
    await expect(t.c.billing.collect(inB, { patientId: p.id, invoiceId: fin.id, amount: 1000, mode: "CASH", reference: undefined, asAdvance: false, counter: "MAIN", idempotencyKey: newKey() })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await t.c.billing.collect(inA, { patientId: p.id, invoiceId: fin.id, amount: 1000, mode: "CASH", reference: undefined, asAdvance: false, counter: "MAIN", idempotencyKey: newKey() });
    await expect(t.c.billing.refund(inB, { patientId: p.id, invoiceId: fin.id, amount: 500, mode: "CASH", reference: undefined, reason: "wrong branch", counter: "MAIN", idempotencyKey: newKey() })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(t.c.billing.creditNote(inB, { invoiceId: fin.id, amount: 100, reason: "wrong branch" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await t.c.billing.listInvoices({ limit: 50, branchId: branchB })).items.map((i) => i.id)).not.toContain(fin.id);
    expect((await t.c.billing.listInvoices({ limit: 50, branchId: t.branchId })).items.map((i) => i.id)).toContain(fin.id);
    expect((await t.c.opd.queue({ branchId: branchB })).map((q) => q.id)).not.toContain(tok.id);
  });

  it("beds and admissions of another branch are refused; boards show only this branch", async () => {
    const wardB = await t.c.ipd.createWard({ ...t.actor, branchId: branchB }, { name: "B Ward", type: "GENERAL", dailyCharge: 10000 });
    const bedB = await t.c.ipd.addBed(t.actor, { wardId: wardB.id, code: "B-1" });
    const p = await makePatient(t, "Branch Admit");
    await expect(t.c.ipd.admit(scoped(t.branchId), { patientId: p.id, bedId: bedB.id, idempotencyKey: newKey() })).rejects.toMatchObject({ code: "NOT_FOUND" });
    const adm = await t.c.ipd.admit({ ...scoped(branchB) }, { patientId: p.id, bedId: bedB.id, idempotencyKey: newKey() });
    await expect(t.c.ipd.discharge(scoped(t.branchId), { admissionId: adm.id, acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await t.c.ipd.wards(t.branchId)).map((w) => w.id)).not.toContain(wardB.id);
    expect((await t.c.ipd.active(t.branchId)).map((a) => a.id)).not.toContain(adm.id);
    expect((await t.c.ipd.active(branchB)).map((a) => a.id)).toContain(adm.id);

    const er = await t.c.emergency.register({ ...scoped(branchB) }, { gender: "MALE", idempotencyKey: newKey() });
    await expect(t.c.emergency.triage(scoped(t.branchId), { caseId: er.id, version: er.version, level: "RED" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await t.c.emergency.board(t.branchId)).map((c) => c.id)).not.toContain(er.id);
    expect((await t.c.emergency.board(branchB)).map((c) => c.id)).toContain(er.id);
  });
});
