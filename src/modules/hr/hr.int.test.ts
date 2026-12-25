import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { istDate } from "@/shared/dates";
import { createTestTenant, type TestTenant } from "@/test/db";
import { makeDoctor, makePatient } from "@/test/fixtures";
import { newKey } from "@/test/keys";
import { salaryFor, workingDays } from "./services/hr.service";

let t: TestTenant;
let staffId: string;
const owner = () => ({ ...t.actor, roleKeys: ["owner"] });

beforeAll(async () => {
  t = await createTestTenant("hr");
  const role = (await t.c.repos.roles.list()).find((r) => r.key === "nurse")!;
  staffId = (await t.c.repos.staff.create({ userId: "u-nurse", name: "Nurse Rekha", email: "n@x.test", phone: null, branchId: t.branchId, departmentId: null, roleIds: [role.id] }, "t")).id;
});
afterAll(async () => t?.drop());

describe("staff", () => {
  it("salary maths: absent working days deducted, integer paise", () => {
    expect(workingDays("2026-02")).toBe(24);
    expect(salaryFor(2_400_000, "2026-02", 24)).toEqual({ grossPaise: 2_400_000, deductionsPaise: 0, netPaise: 2_400_000 });
    expect(salaryFor(2_400_000, "2026-02", 23).deductionsPaise).toBe(100_000);
  });

  it("blocks overlapping shifts and check-out before check-in", async () => {
    const day = istDate();
    await t.c.hr.addShift(t.actor, { staffId, date: day, startMinute: 480, endMinute: 960 });
    await expect(t.c.hr.addShift(t.actor, { staffId, date: day, startMinute: 900, endMinute: 1200 })).rejects.toMatchObject({ code: "SHIFT_OVERLAP" });
    const now = new Date();
    await t.c.hr.markAttendance(t.actor, { staffId, date: day, checkIn: new Date(now.getTime() - 3_600_000), acknowledgedWarnings: [] });
    await expect(t.c.hr.markAttendance(t.actor, { staffId, date: day, checkOut: new Date(now.getTime() - 2 * 3_600_000), acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "CHECKOUT_BEFORE_CHECKIN" });
  });

  it("salary cannot be paid twice; attendance change after preparation warns", async () => {
    await t.c.hr.setSalary(t.actor, staffId, 2_000_000);
    const month = istDate().slice(0, 7);
    const runs = await t.c.hr.prepareSalary(t.actor, month);
    expect(runs).toHaveLength(1);
    await t.c.hr.paySalary(t.actor, { runId: runs[0]!.id, mode: "BANK", reference: "NEFT1" });
    await expect(t.c.hr.paySalary(t.actor, { runId: runs[0]!.id, mode: "BANK" })).rejects.toMatchObject({ code: "SALARY_PAID" });
    expect(await t.c.hr.prepareSalary(t.actor, month)).toHaveLength(0);
    await expect(t.c.hr.markAttendance(t.actor, { staffId, date: istDate(), checkOut: new Date(), acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "WARNINGS_REQUIRE_REASON" });
  });

  it("commission and profit trace back to their source entries", async () => {
    const doctor = await makeDoctor(t, { name: "Dr Commission", fee: 100000 });
    await t.c.hr.setCommissionRule(t.actor, { doctorId: doctor.id, category: "CONSULTATION", percent: 30 });
    const p = await makePatient(t, "Commission Patient");
    const tok = await t.c.opd.createWalkInToken(t.actor, { patientId: p.id, doctorId: doctor.id, priority: "NORMAL", idempotencyKey: newKey() });
    const draft = await t.c.billing.createDraft(t.actor, { patientId: p.id, encounterId: tok.encounterId, idempotencyKey: newKey() });
    const inv = await t.c.billing.finalize(owner(), { invoiceId: draft.id, version: draft.version, acknowledgedWarnings: [] });
    await t.c.billing.collect(t.actor, { patientId: p.id, invoiceId: inv.id, amount: 100000, mode: "CASH", reference: undefined, asAdvance: false, counter: "MAIN", idempotencyKey: newKey() });
    const month = istDate().slice(0, 7);
    expect((await t.c.hr.calculateCommissions(t.actor, month)).created).toBe(1);
    expect((await t.c.hr.calculateCommissions(t.actor, month)).created).toBe(0); // idempotent
    const entries = await t.c.hr.commissions(month);
    const entry = entries.find((e) => e.doctorId === doctor.id)!;
    expect(entry.amountPaise).toBe(30000);
    expect(entry.invoiceNumber).toBe(inv.number);
    const charge = await t.db.charge.findUnique({ where: { id: entry.chargeId } });
    expect(charge?.invoiceId).toBe(inv.id);
    await t.c.hr.payCommissions(t.actor, doctor.id, month);
    await t.c.accounts.addExpense(t.actor, { date: istDate(), category: "Rent", amount: 500000, mode: "BANK", reference: "RENT-DEC" });
    const supplier = await t.c.pharmacy.createSupplier(t.actor, { name: "Vendor A" });
    await t.c.accounts.payVendor(t.actor, { supplierId: supplier.id, date: istDate(), amount: 20000, mode: "CASH", idempotencyKey: newKey() });
    const report = await t.c.accounts.profit(istDate(), istDate());
    // Every figure equals the sum of its listed source entries.
    expect(report.incomeTotal).toBe(report.income.reduce((a, l) => a + l.amountPaise, 0));
    expect(report.expenseTotal).toBe(report.expenses.reduce((a, l) => a + l.amountPaise, 0));
    expect(report.profit).toBe(report.incomeTotal - report.expenseTotal);
    expect(report.income.some((l) => l.sourceType === "Payment")).toBe(true);
    expect(new Set(report.expenses.map((l) => l.sourceType))).toEqual(new Set(["Expense", "VendorPayment", "SalaryRun", "CommissionEntry"]));
    for (const l of [...report.income, ...report.expenses]) expect(l.sourceId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("expenses and vendor payments are append-only", async () => {
    await expect(t.db.expense.deleteMany({})).rejects.toThrow(/SETU_IMMUTABLE/);
  });
});

describe("leads", () => {
  it("lead status changes follow the rules", async () => {
    const l = await t.c.leads.create(t.actor, { name: "Enquiry One", phone: "+919811100000", source: "WALK_IN", interest: "Health check-up" });
    const c = await t.c.leads.update(t.actor, { leadId: l.id, version: l.version, status: "CONVERTED" });
    await expect(t.c.leads.update(t.actor, { leadId: l.id, version: c.version, status: "NEW" })).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
  });
});
