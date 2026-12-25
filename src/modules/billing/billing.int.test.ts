import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { istDate } from "@/shared/dates";
import { actorWith, createTestTenant, type TestTenant } from "@/test/db";
import { makeDoctor, makePatient } from "@/test/fixtures";
import { newKey } from "@/test/keys";
import { ALL_PERMISSIONS, DEFAULT_ROLES } from "@/modules/registry";
import { dueOf } from "./domain/types";

let t: TestTenant;
let doctorId: string;
const owner = () => ({ ...t.actor, roleKeys: ["owner", "doctor"] });

beforeAll(async () => {
  t = await createTestTenant("bill");
  doctorId = (await makeDoctor(t, { fee: 50000 })).id;
});
afterAll(async () => t?.drop());

async function visit(name = "Bill Patient") {
  const p = await makePatient(t, name);
  const tok = await t.c.opd.createWalkInToken(t.actor, { patientId: p.id, doctorId, priority: "NORMAL", idempotencyKey: newKey() });
  return { patient: p, encounterId: tok.encounterId };
}

async function finalInvoice(name?: string) {
  const v = await visit(name);
  const draft = await t.c.billing.createDraft(t.actor, { patientId: v.patient.id, encounterId: v.encounterId, idempotencyKey: newKey() });
  const fin = await t.c.billing.finalize(owner(), { invoiceId: draft.id, version: draft.version, acknowledgedWarnings: [] });
  return { ...v, invoice: fin };
}

describe("registration to paid bill", () => {
  it("full journey: token adds consultation charge; prescription signed; invoice paid with mixed modes; totals match", async () => {
    const { patient, encounterId } = await visit("Journey Patient");
    // Consultation
    const rx = await t.c.prescriptions.openForEncounter(owner(), encounterId);
    const saved = await t.c.prescriptions.saveDraft(owner(), {
      prescriptionId: rx.id, version: rx.version, complaints: "Fever 2 days", findings: undefined, diagnosis: "Viral fever", advice: "Rest, fluids",
      clinicalNotes: undefined, followUpDate: undefined, items: [{ medicineName: "Paracetamol 650", dose: "1 tab", frequency: "1-0-1", durationDays: 3, route: undefined, instructions: "After food" }], labOrders: [],
    });
    const signed = await t.c.prescriptions.sign(owner(), { prescriptionId: rx.id, version: saved.version, acknowledgedWarnings: [] });
    expect(signed.status).toBe("SIGNED");
    // Billing
    const draft = await t.c.billing.createDraft(t.actor, { patientId: patient.id, encounterId, idempotencyKey: newKey() });
    expect(draft.lines).toHaveLength(1);
    expect(draft.totalPaise).toBe(50000);
    const services = await t.c.billing.saveServiceItem(t.actor, { code: "DRESSING", name: "Dressing", category: "PROCEDURE", price: 15050, taxExempt: true, active: true });
    const withLine = await t.c.billing.addServiceLine(t.actor, { invoiceId: draft.id, serviceItemId: services.id, quantity: 2 });
    expect(withLine.totalPaise).toBe(50000 + 30100);
    const disc = await t.c.billing.setDiscount(owner(), { invoiceId: draft.id, version: withLine.version, discount: 101, reason: "rounding", acknowledgedWarnings: [] });
    const fin = await t.c.billing.finalize(owner(), { invoiceId: draft.id, version: disc.version, acknowledgedWarnings: [] });
    expect(fin.status).toBe("FINAL");
    expect(fin.number).toMatch(/^INV-\d{4}-\d{6}$/);
    expect(fin.totalPaise).toBe(79999);
    // lines add up exactly
    expect(fin.lines.reduce((a, l) => a + l.totalPaise, 0)).toBe(fin.totalPaise);
    expect(fin.lines.reduce((a, l) => a + l.discountPaise, 0)).toBe(101);
    // mixed payment: part cash, rest UPI
    await t.c.billing.collect(t.actor, { patientId: patient.id, invoiceId: fin.id, amount: 30000, mode: "CASH", reference: undefined, asAdvance: false, counter: "MAIN", idempotencyKey: newKey() });
    await t.c.billing.collect(t.actor, { patientId: patient.id, invoiceId: fin.id, amount: 49999, mode: "UPI", reference: "UPI123", asAdvance: false, counter: "MAIN", idempotencyKey: newKey() });
    const { invoice, payments } = await t.c.billing.get(fin.id);
    expect(invoice.duePaise).toBe(0);
    expect(payments.reduce((a, p) => a + p.amountPaise, 0)).toBe(invoice.totalPaise);
    expect(dueOf(invoice)).toBe(invoice.duePaise);
  });
});

describe("billing rules", () => {
  it("empty bill cannot be finalised", async () => {
    const p = await makePatient(t, "Empty Bill");
    const draft = await t.c.billing.createDraft(t.actor, { patientId: p.id, idempotencyKey: newKey() });
    await expect(t.c.billing.finalize(owner(), { invoiceId: draft.id, version: draft.version, acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "EMPTY_BILL" });
  });

  it("discount: above the bill and above the role limit are blocked; above usual warns", async () => {
    const v = await visit("Discount Patient");
    const draft = await t.c.billing.createDraft(t.actor, { patientId: v.patient.id, encounterId: v.encounterId, idempotencyKey: newKey() });
    const reception = actorWith(t.actor, DEFAULT_ROLES.find((r) => r.key === "reception")!.permissions, { roleKeys: ["reception"] });
    await expect(t.c.billing.setDiscount(owner(), { invoiceId: draft.id, version: draft.version, discount: 50001, reason: "x", acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "DISCOUNT_ABOVE_BILL" });
    // reception limit is 10% = 5000 paise
    await expect(t.c.billing.setDiscount(reception, { invoiceId: draft.id, version: draft.version, discount: 5001, reason: "x", acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "DISCOUNT_ABOVE_ROLE_LIMIT" });
    await expect(t.c.billing.setDiscount(reception, { invoiceId: draft.id, version: draft.version, discount: 5000, reason: "senior citizen", acknowledgedWarnings: [] })).resolves.toBeTruthy();
    const again = (await t.c.billing.get(draft.id)).invoice;
    await expect(t.c.billing.setDiscount(owner(), { invoiceId: draft.id, version: again.version, discount: 10000, reason: "staff", acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "WARNINGS_REQUIRE_REASON" });
  });

  it("payment above dues is blocked unless saved as advance; UPI needs a reference", async () => {
    const { patient, invoice } = await finalInvoice("Over Payer");
    await expect(t.c.billing.collect(t.actor, { patientId: patient.id, invoiceId: invoice.id, amount: 60000, mode: "CASH", reference: undefined, asAdvance: false, counter: "MAIN", idempotencyKey: newKey() })).rejects.toMatchObject({ code: "PAYMENT_ABOVE_DUE" });
    const p = await t.c.billing.collect(t.actor, { patientId: patient.id, invoiceId: invoice.id, amount: 60000, mode: "CASH", reference: undefined, asAdvance: true, counter: "MAIN", idempotencyKey: newKey() });
    expect(p.amountPaise).toBe(50000);
    expect(await t.c.billing.advanceBalance([patient.id])).toBe(10000);
    await expect(t.db.payment.create({ data: { branchId: t.branchId, receiptNumber: "X1", patientId: patient.id, kind: "PAYMENT", mode: "UPI", amountPaise: 100, businessDate: new Date(), idempotencyKey: newKey(), createdBy: "t" } })).rejects.toThrow();
  });

  it("a double click (same idempotency key) charges once; parallel payments never overpay", async () => {
    const { patient, invoice } = await finalInvoice("Double Clicker");
    const key = newKey();
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => t.c.billing.collect(t.actor, { patientId: patient.id, invoiceId: invoice.id, amount: 20000, mode: "CASH", reference: undefined, asAdvance: false, counter: "MAIN", idempotencyKey: key })));
    const ids = new Set(results.filter((r) => r.status === "fulfilled").map((r) => (r as PromiseFulfilledResult<{ id: string }>).value.id));
    expect(ids.size).toBe(1);
    // 10 parallel different payments of 10000 on a remaining due of 30000: exactly 3 succeed
    const par = await Promise.allSettled(Array.from({ length: 10 }, () => t.c.billing.collect(t.actor, { patientId: patient.id, invoiceId: invoice.id, amount: 10000, mode: "CASH", reference: undefined, asAdvance: false, counter: "MAIN", idempotencyKey: newKey() })));
    expect(par.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    const after = (await t.c.billing.get(invoice.id)).invoice;
    expect(after.duePaise).toBe(0);
    expect(after.paidPaise).toBe(after.totalPaise);
  });

  it("refund above the amount paid is blocked; refunds and credit notes keep totals consistent", async () => {
    const { patient, invoice } = await finalInvoice("Refund Patient");
    await t.c.billing.collect(t.actor, { patientId: patient.id, invoiceId: invoice.id, amount: 50000, mode: "CASH", reference: undefined, asAdvance: false, counter: "MAIN", idempotencyKey: newKey() });
    await expect(t.c.billing.refund(owner(), { patientId: patient.id, invoiceId: invoice.id, amount: 50001, mode: "CASH", reference: undefined, reason: "overcharged", counter: "MAIN", idempotencyKey: newKey() })).rejects.toMatchObject({ code: "REFUND_ABOVE_PAID" });
    await t.c.billing.creditNote(owner(), { invoiceId: invoice.id, amount: 10000, reason: "wrong charge" });
    await t.c.billing.refund(owner(), { patientId: patient.id, invoiceId: invoice.id, amount: 10000, mode: "CASH", reference: undefined, reason: "credit note refund", counter: "MAIN", idempotencyKey: newKey() });
    const inv = (await t.c.billing.get(invoice.id)).invoice;
    expect(inv.duePaise).toBe(0);
    expect(dueOf(inv)).toBe(0);
    await expect(t.c.billing.creditNote(owner(), { invoiceId: invoice.id, amount: 40001, reason: "too much" })).rejects.toMatchObject({ code: "CREDIT_ABOVE_TOTAL" });
  });

  it("final invoices cannot be edited or deleted, even directly in the database", async () => {
    const { invoice } = await finalInvoice("Immutable Bill");
    await expect(t.db.$executeRawUnsafe(`UPDATE "Invoice" SET "totalPaise" = 1 WHERE id = '${invoice.id}'`)).rejects.toThrow(/SETU_IMMUTABLE|check constraint/);
    await expect(t.db.$executeRawUnsafe(`DELETE FROM "Invoice" WHERE id = '${invoice.id}'`)).rejects.toThrow(/SETU_IMMUTABLE/);
    await expect(t.db.$executeRawUnsafe(`UPDATE "InvoiceLine" SET "unitPricePaise" = 1 WHERE "invoiceId" = '${invoice.id}'`)).rejects.toThrow(/SETU_IMMUTABLE/);
  });

  it("unpaid older bill warns when finalising another", async () => {
    const { patient } = await finalInvoice("Older Dues");
    const tok = await t.c.opd.createWalkInToken(t.actor, { patientId: patient.id, doctorId, priority: "NORMAL", idempotencyKey: newKey() });
    const draft = await t.c.billing.createDraft(t.actor, { patientId: patient.id, encounterId: tok.encounterId, idempotencyKey: newKey() });
    await expect(t.c.billing.finalize(owner(), { invoiceId: draft.id, version: draft.version, acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "WARNINGS_REQUIRE_REASON" });
  });

  it("cash closing: difference needs a reason; the same counter and day cannot close twice", async () => {
    const { patient, invoice } = await finalInvoice("Cash Closer");
    await t.c.billing.collect(t.actor, { patientId: patient.id, invoiceId: invoice.id, amount: 50000, mode: "CASH", reference: undefined, asAdvance: false, counter: "MAIN", idempotencyKey: newKey() });
    const day = istDate();
    const summary = await t.c.billing.cashSummary(day, "MAIN");
    await expect(t.c.billing.closeCash(t.actor, { counter: "MAIN", businessDate: day, countedCash: summary.systemCash - 100, acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "WARNINGS_REQUIRE_REASON" });
    await t.c.billing.closeCash(t.actor, { counter: "MAIN", businessDate: day, countedCash: summary.systemCash - 100, acknowledgedWarnings: [{ code: "CASH_DIFFERENCE", reason: "₹1 coin short" }] });
    await expect(t.c.billing.closeCash(t.actor, { counter: "MAIN", businessDate: day, countedCash: summary.systemCash, acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "ALREADY_CLOSED" });
  });

  it("GST: taxable service splits CGST/SGST; inter-state buyer GSTIN gives IGST", async () => {
    const rate = await t.c.billing.createTaxRate(t.actor, { name: "GST 18%", ratePercent: 18 });
    const item = await t.c.billing.saveServiceItem(t.actor, { code: "COSMETIC", name: "Cosmetic procedure", category: "PROCEDURE", price: 100000, hsnSac: "999722", taxRateId: rate.id, taxExempt: false, active: true });
    const profile = await t.c.settings.get("clinic.profile");
    const { _version, ...p } = profile;
    await t.c.settings.set(t.actor, "clinic.profile", { ...p, stateCode: "27" }, _version);
    const v = await visit("GST Patient");
    const draft = await t.c.billing.createDraft(t.actor, { patientId: v.patient.id, encounterId: v.encounterId, idempotencyKey: newKey() });
    const withItem = await t.c.billing.addServiceLine(t.actor, { invoiceId: draft.id, serviceItemId: item.id, quantity: 1 });
    const line = withItem.lines.find((l) => l.description === "Cosmetic procedure")!;
    expect(line.cgstPaise + line.sgstPaise).toBe(18000);
    expect(line.igstPaise).toBe(0);
    const inter = await t.c.billing.setDiscount(owner(), { invoiceId: draft.id, version: withItem.version, discount: 0, reason: undefined, buyerGstin: "29AAPFU0939F1ZV", acknowledgedWarnings: [] });
    expect(inter.lines.find((l) => l.description === "Cosmetic procedure")!.igstPaise).toBe(18000);
  });
});

describe("prescriptions", () => {
  it("signing needs a doctor role; signed is immutable; amendment makes a new version", async () => {
    const { encounterId } = await visit("Rx Patient");
    const notDoctor = actorWith(t.actor, ALL_PERMISSIONS, { roleKeys: ["owner"] });
    const rx = await t.c.prescriptions.openForEncounter(owner(), encounterId);
    const saved = await t.c.prescriptions.saveDraft(owner(), { prescriptionId: rx.id, version: rx.version, complaints: undefined, findings: undefined, diagnosis: "Cold", advice: undefined, clinicalNotes: undefined, followUpDate: undefined, items: [{ medicineName: "Cetirizine 10", dose: "1 tab", frequency: "0-0-1", durationDays: 5, route: undefined, instructions: undefined }], labOrders: [] });
    await expect(t.c.prescriptions.sign(notDoctor, { prescriptionId: rx.id, version: saved.version, acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "NOT_A_DOCTOR" });
    const signed = await t.c.prescriptions.sign(owner(), { prescriptionId: rx.id, version: saved.version, acknowledgedWarnings: [] });
    await expect(t.db.$executeRawUnsafe(`UPDATE "Prescription" SET diagnosis = 'changed' WHERE id = '${signed.id}'`)).rejects.toThrow(/SETU_IMMUTABLE/);
    await expect(t.db.$executeRawUnsafe(`UPDATE "PrescriptionItem" SET dose = '2 tab' WHERE "prescriptionId" = '${signed.id}'`)).rejects.toThrow(/SETU_IMMUTABLE/);
    const amended = await t.c.prescriptions.amend(owner(), { prescriptionId: signed.id, reason: "dose correction" });
    expect(amended.versionNo).toBe(2);
    expect(amended.previousVersionId).toBe(signed.id);
    const signed2 = await t.c.prescriptions.sign(owner(), { prescriptionId: amended.id, version: amended.version, acknowledgedWarnings: [] });
    expect(signed2.status).toBe("SIGNED");
    expect((await t.c.prescriptions.get(signed.id))?.supersededAt).not.toBeNull();
  });

  it("allergy match, duplicate medicine and very long duration need reasons", async () => {
    const p = await makePatient(t, "Allergic Patient");
    await t.c.patients.addAllergy(t.actor, { patientId: p.id, allergen: "Amoxicillin", severity: "SEVERE" });
    const tok = await t.c.opd.createWalkInToken(t.actor, { patientId: p.id, doctorId, priority: "NORMAL", idempotencyKey: newKey() });
    const rx = await t.c.prescriptions.openForEncounter(owner(), tok.encounterId);
    const items = [
      { medicineName: "Amoxicillin 500", dose: "1 cap", frequency: "1-1-1", durationDays: 5, route: undefined, instructions: undefined },
      { medicineName: "Metformin 500", dose: "1 tab", frequency: "1-0-1", durationDays: 180, route: undefined, instructions: undefined },
      { medicineName: "metformin 500", dose: "1 tab", frequency: "1-0-1", durationDays: 5, route: undefined, instructions: undefined },
    ];
    const saved = await t.c.prescriptions.saveDraft(owner(), { prescriptionId: rx.id, version: rx.version, complaints: undefined, findings: undefined, diagnosis: "x", advice: undefined, clinicalNotes: undefined, followUpDate: undefined, items, labOrders: [] });
    try {
      await t.c.prescriptions.sign(owner(), { prescriptionId: rx.id, version: saved.version, acknowledgedWarnings: [] });
      expect.fail("should warn");
    } catch (e) {
      const codes = ((e as { warnings: { code: string }[] }).warnings ?? []).map((w) => w.code).sort();
      expect(codes).toEqual(["ALLERGY_0", "DUPLICATE_2", "LONG_DURATION_1"].sort());
    }
    const signed = await t.c.prescriptions.sign(owner(), {
      prescriptionId: rx.id, version: saved.version,
      acknowledgedWarnings: [{ code: "ALLERGY_0", reason: "tolerated before, test dose done" }, { code: "DUPLICATE_2", reason: "typo kept for test" }, { code: "LONG_DURATION_1", reason: "chronic diabetes" }],
    });
    expect(signed.items[0]?.allergyOverrideReason).toBe("tolerated before, test dose done");
  });

  it("follow-up date in the past is blocked", async () => {
    const { encounterId } = await visit("Followup Patient");
    const rx = await t.c.prescriptions.openForEncounter(owner(), encounterId);
    await expect(t.c.prescriptions.saveDraft(owner(), { prescriptionId: rx.id, version: rx.version, complaints: undefined, findings: undefined, diagnosis: "x", advice: undefined, clinicalNotes: undefined, followUpDate: "2020-01-01", items: [], labOrders: [] })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });
});
