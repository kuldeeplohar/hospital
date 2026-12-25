import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dueOf } from "@/modules/billing/domain/types";
import { addDays, istDate } from "@/shared/dates";
import { createTestTenant, type TestTenant } from "@/test/db";
import { makeDoctor, makePatient } from "@/test/fixtures";
import { newKey } from "@/test/keys";

let t: TestTenant;
let doctorId: string;
let insurerId: string;
const owner = () => ({ ...t.actor, roleKeys: ["owner", "doctor"] });

beforeAll(async () => {
  t = await createTestTenant("ins");
  doctorId = (await makeDoctor(t, { fee: 50000 })).id;
  insurerId = (await t.c.insurance.createInsurer(t.actor, { name: "Demo Health Insurance", kind: "INSURER", requiredDocs: ["POLICY_COPY", "ID_PROOF"] })).id;
});
afterAll(async () => t?.drop());

/** A final bill of ₹1,000 (consultation ₹500 + procedure ₹500) with a valid policy. */
async function insuredBill(name: string, policy: { from?: string; to?: string } = {}) {
  const p = await makePatient(t, name);
  const tok = await t.c.opd.createWalkInToken(t.actor, { patientId: p.id, doctorId, priority: "NORMAL", idempotencyKey: newKey() });
  await t.c.billing.addCharge(t.actor, { encounterId: tok.encounterId, patientId: p.id, category: "PROCEDURE", description: "Dressing", quantity: 1, unitPricePaise: 50000, sourceType: "test", sourceId: newKey() });
  const draft = await t.c.billing.createDraft(t.actor, { patientId: p.id, encounterId: tok.encounterId, idempotencyKey: newKey() });
  const inv = await t.c.billing.finalize(owner(), { invoiceId: draft.id, version: draft.version, acknowledgedWarnings: [] });
  const pol = await t.c.insurance.addPolicy(t.actor, {
    patientId: p.id, insurerId, tpaId: null, policyNumber: `POL-${newKey().slice(0, 8)}`, memberId: null, holderName: name,
    validFrom: (policy.from ?? addDays(istDate(), -30)) as never, validTo: (policy.to ?? addDays(istDate(), 300)) as never, sumInsuredPaise: 50_000_000,
  });
  return { patient: p, encounterId: tok.encounterId, invoice: inv, policy: pol };
}

async function upload(patientId: string, kind: string) {
  return t.c.patients.addDocument(t.actor, { patientId, kind, fileKey: `test/${newKey()}`, fileName: `${kind}.pdf`, mimeType: "application/pdf", sizeBytes: 1000 });
}

describe("Insurance", () => {
  it("patient and insurer dues stay separate through claim, query, approval, settlement and shortfall", async () => {
    const b = await insuredBill("Insured Asha");
    expect(b.invoice.totalPaise).toBe(100000);
    const claim = await t.c.insurance.createClaim(t.actor, { policyId: b.policy.id, invoiceId: b.invoice.id, claimed: 70000, acknowledgedWarnings: [], idempotencyKey: newKey() });
    let split = await t.c.insurance.dueSplit(b.invoice.id);
    expect(split).toMatchObject({ due: 100000, insurer: 70000, patient: 30000 });
    expect(await t.c.billing.patientDues([b.patient.id])).toBe(30000);

    // The patient cannot pay the insurer's part (unless keeping the extra as advance).
    await expect(t.c.billing.collect(t.actor, { patientId: b.patient.id, invoiceId: b.invoice.id, amount: 100000, mode: "CASH", reference: undefined, asAdvance: false, counter: "MAIN", idempotencyKey: newKey() })).rejects.toMatchObject({ code: "PAYMENT_ABOVE_DUE" });
    await t.c.billing.collect(t.actor, { patientId: b.patient.id, invoiceId: b.invoice.id, amount: 30000, mode: "CASH", reference: undefined, asAdvance: false, counter: "MAIN", idempotencyKey: newKey() });
    split = await t.c.insurance.dueSplit(b.invoice.id);
    expect(split).toMatchObject({ due: 70000, insurer: 70000, patient: 0 });

    // Required documents block submission until attached.
    await expect(t.c.insurance.submit(t.actor, { claimId: claim.id, version: claim.version })).rejects.toMatchObject({ code: "CLAIM_DOCUMENTS_MISSING" });
    await t.c.insurance.attachDocument(t.actor, { claimId: claim.id, documentId: (await upload(b.patient.id, "ID_PROOF")).id, kind: "ID_PROOF" });
    await t.c.insurance.attachDocument(t.actor, { claimId: claim.id, documentId: (await upload(b.patient.id, "INSURANCE")).id, kind: "POLICY_COPY" });
    let c = await t.c.insurance.submit(t.actor, { claimId: claim.id, version: claim.version });
    c = await t.c.insurance.raiseQuery(t.actor, { claimId: c.id, version: c.version, question: "Send OPD notes" });
    const q = (await t.c.insurance.queries(c.id))[0]!;
    c = await t.c.insurance.answerQuery(t.actor, { claimId: c.id, queryId: q.id, response: "Notes sent by email" });
    expect(c.status).toBe("SUBMITTED");
    await expect(t.c.insurance.decide(t.actor, { claimId: c.id, version: c.version, status: "APPROVED", approved: 80000 })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    c = await t.c.insurance.decide(t.actor, { claimId: c.id, version: c.version, status: "APPROVED", approved: 60000, insurerRef: "AUTH-1" });
    // Approved less than claimed: ₹100 shortfall is now the patient's.
    split = await t.c.insurance.dueSplit(b.invoice.id);
    expect(split).toMatchObject({ due: 70000, insurer: 60000, patient: 10000 });

    await expect(t.c.insurance.settle(t.actor, { claimId: c.id, version: c.version, settled: 60000, tds: 1000, reference: "NEFT1", idempotencyKey: newKey() })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    c = await t.c.insurance.settle(t.actor, { claimId: c.id, version: c.version, settled: 59000, tds: 1000, reference: "NEFT1", idempotencyKey: newKey() });
    expect(c).toMatchObject({ status: "SETTLED", disallowedPaise: 10000 });
    split = await t.c.insurance.dueSplit(b.invoice.id);
    expect(split).toMatchObject({ due: 10000, insurer: 0, patient: 10000, paidByInsurer: 60000 });
    expect(await t.c.billing.patientDues([b.patient.id])).toBe(10000);
    const inv = (await t.c.billing.get(b.invoice.id)).invoice;
    expect(dueOf(inv)).toBe(10000);
    // The patient can be refunded only what the patient paid, never the insurer's money.
    await expect(t.c.billing.refund(t.actor, { patientId: b.patient.id, invoiceId: b.invoice.id, amount: 40000, mode: "CASH", reference: undefined, reason: "test refund", counter: "MAIN", idempotencyKey: newKey() })).rejects.toMatchObject({ code: "REFUND_ABOVE_PAID" });
    // A settled claim is final in the database.
    await expect(t.db.claim.update({ where: { id: c.id }, data: { settledPaise: 1 } })).rejects.toThrow();
  });

  it("blocks expired policy, claims above the final bill (even in parallel); warns above approved pre-auth", async () => {
    const old = await insuredBill("Expired Policy", { from: addDays(istDate(), -400), to: addDays(istDate(), -10) });
    await expect(t.c.insurance.requestPreAuth(t.actor, { policyId: old.policy.id, encounterId: old.encounterId, requested: 50000 })).rejects.toMatchObject({ code: "POLICY_EXPIRED" });
    await expect(t.c.insurance.createClaim(t.actor, { policyId: old.policy.id, invoiceId: old.invoice.id, claimed: 50000, acknowledgedWarnings: [], idempotencyKey: newKey() })).rejects.toMatchObject({ code: "POLICY_EXPIRED" });

    const b = await insuredBill("Bill Limit");
    await expect(t.c.insurance.createClaim(t.actor, { policyId: b.policy.id, invoiceId: b.invoice.id, claimed: 100001, acknowledgedWarnings: [], idempotencyKey: newKey() })).rejects.toMatchObject({ code: "CLAIM_ABOVE_BILL" });
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => t.c.insurance.createClaim(t.actor, { policyId: b.policy.id, invoiceId: b.invoice.id, claimed: 60000, acknowledgedWarnings: [], idempotencyKey: newKey() })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);

    const pa = await insuredBill("PreAuth Patient");
    let auth = await t.c.insurance.requestPreAuth(t.actor, { policyId: pa.policy.id, encounterId: pa.encounterId, requested: 90000 });
    auth = await t.c.insurance.decidePreAuth(t.actor, { preAuthId: auth.id, version: auth.version, status: "PARTIAL", approved: 50000 });
    await expect(t.c.insurance.createClaim(t.actor, { policyId: pa.policy.id, invoiceId: pa.invoice.id, preAuthId: auth.id, claimed: 80000, acknowledgedWarnings: [], idempotencyKey: newKey() })).rejects.toMatchObject({ code: "WARNINGS_REQUIRE_REASON" });
    const c = await t.c.insurance.createClaim(t.actor, { policyId: pa.policy.id, invoiceId: pa.invoice.id, preAuthId: auth.id, claimed: 80000, acknowledgedWarnings: [{ code: "CLAIM_ABOVE_APPROVED", reason: "enhancement requested" }], idempotencyKey: newKey() });
    expect(c.status).toBe("DRAFT");
  });

  it("a rejected claim returns the whole due to the patient", async () => {
    const b = await insuredBill("Rejected Claim");
    await upload(b.patient.id, "ID_PROOF");
    let c = await t.c.insurance.createClaim(t.actor, { policyId: b.policy.id, invoiceId: b.invoice.id, claimed: 100000, acknowledgedWarnings: [], idempotencyKey: newKey() });
    expect(await t.c.billing.patientDues([b.patient.id])).toBe(0);
    for (const kind of ["ID_PROOF", "POLICY_COPY"]) await t.c.insurance.attachDocument(t.actor, { claimId: c.id, documentId: (await upload(b.patient.id, "OTHER")).id, kind: kind as never });
    c = await t.c.insurance.submit(t.actor, { claimId: c.id, version: c.version });
    await expect(t.c.insurance.decide(t.actor, { claimId: c.id, version: c.version, status: "REJECTED" })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await t.c.insurance.decide(t.actor, { claimId: c.id, version: c.version, status: "REJECTED", reason: "Not covered: OPD" });
    expect(await t.c.insurance.dueSplit(b.invoice.id)).toMatchObject({ due: 100000, insurer: 0, patient: 100000 });
    expect(await t.c.billing.patientDues([b.patient.id])).toBe(100000);
  });
});
