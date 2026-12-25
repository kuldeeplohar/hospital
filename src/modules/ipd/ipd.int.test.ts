import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, istDate, istToUtc } from "@/shared/dates";
import { createTestTenant, type TestTenant } from "@/test/db";
import { makePatient } from "@/test/fixtures";
import { newKey } from "@/test/keys";
import { bedDays } from "./domain/types";

let t: TestTenant;
let general: string;
let icu: string;
const doctor = () => ({ ...t.actor, roleKeys: ["doctor", "owner"] });

async function bed(wardId: string, code: string) {
  return (await t.c.ipd.addBed(t.actor, { wardId, code })).id;
}

beforeAll(async () => {
  t = await createTestTenant("ipd");
  general = (await t.c.ipd.createWard(t.actor, { name: "General", type: "GENERAL", dailyCharge: 100000 })).id;
  icu = (await t.c.ipd.createWard(t.actor, { name: "ICU", type: "ICU", dailyCharge: 500000 })).id;
});
afterAll(async () => t?.drop());

describe("bed-day calculation", () => {
  it("midnight census follows transfers; same-day stay charges one day", () => {
    const d0 = "2026-12-01";
    const admitted = istToUtc(d0, 10 * 60);
    const transfer = istToUtc(addDays(d0, 1), 15 * 60); // day 2 afternoon
    const out = istToUtc(addDays(d0, 3), 11 * 60); // day 4 morning
    const days = bedDays([
      { id: "s1", bedId: "A", startAt: admitted, endAt: transfer, dailyChargePaise: 100 },
      { id: "s2", bedId: "B", startAt: transfer, endAt: out, dailyChargePaise: 500 },
    ], admitted, out, true);
    expect(days.map((d) => [d.date, d.bedId])).toEqual([["2026-12-01", "A"], ["2026-12-02", "B"], ["2026-12-03", "B"]]);
    const same = bedDays([{ id: "s", bedId: "A", startAt: admitted, endAt: istToUtc(d0, 14 * 60), dailyChargePaise: 100 }], admitted, istToUtc(d0, 14 * 60), true);
    expect(same).toHaveLength(1);
  });
});

describe("IPD", () => {
  it("one bed cannot hold two patients — not even with parallel admissions or a direct insert", async () => {
    const b = await bed(general, "G-1");
    const patients = await Promise.all(Array.from({ length: 8 }, (_, i) => makePatient(t, `Bed Racer ${i}`)));
    const results = await Promise.allSettled(patients.map((p) => t.c.ipd.admit(t.actor, { patientId: p.id, bedId: b, idempotencyKey: newKey() })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const adm = (await t.c.ipd.active()).find((a) => a.stays.some((s) => s.bedId === b))!;
    await expect(t.db.bedStay.create({ data: { admissionId: adm.id, bedId: b, startAt: new Date(), dailyChargePaise: 1, createdBy: "x" } })).rejects.toThrow();
  });

  it("same-day discharge with no earlier charges still makes the final bill and stops medicine orders", async () => {
    const p = await makePatient(t, "Same Day");
    const b = await bed(general, "G-9");
    const a = await t.c.ipd.admit(t.actor, { patientId: p.id, bedId: b, advance: 500000, advanceMode: "CASH", idempotencyKey: newKey() });
    await t.c.ipd.orderMedication(doctor(), { admissionId: a.id, medicineName: "Test Tab", dose: "1", route: "Oral", times: ["08:00"] });
    const res = await t.c.ipd.discharge(t.actor, { admissionId: a.id, acknowledgedWarnings: [] }, new Date(Date.now() + 60_000));
    expect(res.invoiceId).toBeTruthy();
    const inv = (await t.c.billing.get(res.invoiceId!)).invoice;
    expect(inv.lines.reduce((s, l) => s + l.quantity * l.unitPricePaise, 0)).toBe(100000);
    expect((await t.c.ipd.medOrders(a.id)).every((o) => o.status === "STOPPED")).toBe(true);
  });

  it("blocks a second active admission, transfer to the same bed, and occupied/blocked beds", async () => {
    const p = await makePatient(t, "Admit Rules");
    const b1 = await bed(general, "G-2");
    const b2 = await bed(general, "G-3");
    const a = await t.c.ipd.admit(t.actor, { patientId: p.id, bedId: b1, idempotencyKey: newKey() });
    await expect(t.c.ipd.admit(t.actor, { patientId: p.id, bedId: b2, idempotencyKey: newKey() })).rejects.toMatchObject({ code: "ALREADY_ADMITTED" });
    await expect(t.c.ipd.transfer(t.actor, { admissionId: a.id, toBedId: b1 })).rejects.toMatchObject({ code: "SAME_BED" });
    await t.c.ipd.setBedStatus(t.actor, { bedId: b2, status: "BLOCKED" });
    await expect(t.c.ipd.transfer(t.actor, { admissionId: a.id, toBedId: b2 })).rejects.toMatchObject({ code: "BED_NOT_AVAILABLE" });
    await expect(t.c.ipd.setBedStatus(t.actor, { bedId: b1, status: "AVAILABLE" })).rejects.toMatchObject({ code: "BED_OCCUPIED" });
  });

  it("final bill matches the full bed history (transfer to ICU); daily charge job is idempotent", async () => {
    const p = await makePatient(t, "Long Stay");
    const g = await bed(general, "G-4");
    const i = await bed(icu, "ICU-1");
    const adm = await t.c.ipd.admit(t.actor, { patientId: p.id, bedId: g, advance: 200000, idempotencyKey: newKey() });
    // Simulate an admission 3 days ago and a transfer to ICU 1 day ago by editing the history directly.
    const admittedAt = istToUtc(addDays(istDate(), -3), 10 * 60);
    const transferAt = istToUtc(addDays(istDate(), -1), 9 * 60);
    await t.db.admission.update({ where: { id: adm.id }, data: { admittedAt } });
    const stay = await t.db.bedStay.findFirstOrThrow({ where: { admissionId: adm.id } });
    await t.db.bedStay.update({ where: { id: stay.id }, data: { startAt: admittedAt } });
    await t.c.ipd.transfer(t.actor, { admissionId: adm.id, toBedId: i }, transferAt);
    await t.c.ipd.dailyCharges(t.actor);
    await t.c.ipd.dailyCharges(t.actor); // twice: no duplicates
    const posted = await t.db.charge.findMany({ where: { sourceType: "ipd.bed-day", patientId: p.id } });
    expect(posted.map((c) => c.unitPricePaise).sort()).toEqual([100000, 100000, 500000]); // day-3, day-2 general; day-1 ICU
    const res = await t.c.ipd.discharge(t.actor, { admissionId: adm.id, acknowledgedWarnings: [{ code: "DISCHARGE_WITH_DUES", reason: "family will pay" }] });
    const inv = (await t.c.billing.get(res.invoiceId!)).invoice;
    const full = await t.c.ipd.get(adm.id);
    const expected = bedDays(full.stays, full.admittedAt, full.dischargedAt!, true).reduce((a, d) => a + d.amountPaise, 0);
    const billedBeds = inv.lines.filter((l) => l.category === "BED").reduce((a, l) => a + l.totalPaise, 0);
    expect(billedBeds).toBe(expected);
    expect(billedBeds).toBe(100000 + 100000 + 500000); // discharge today before midnight: today not charged
    expect((await t.db.bed.findUniqueOrThrow({ where: { id: i } })).status).toBe("CLEANING");
  });

  it("discharge warns about pending reports; signed discharge summary is final", async () => {
    const p = await makePatient(t, "Summary Patient");
    const b = await bed(general, "G-5");
    const adm = await t.c.ipd.admit(t.actor, { patientId: p.id, bedId: b, idempotencyKey: newKey() });
    const test = await t.c.lab.saveTest(t.actor, { code: "CRP", name: "CRP", sampleType: "Blood", valueType: "NUMBER", unit: "mg/L", options: [], price: 0, active: true });
    await t.c.lab.order(t.actor, { patientId: p.id, testIds: [test.id], idempotencyKey: newKey() });
    try {
      await t.c.ipd.discharge(t.actor, { admissionId: adm.id, acknowledgedWarnings: [] });
      expect.fail("should warn");
    } catch (e) {
      expect(((e as { warnings: { code: string }[] }).warnings).map((w) => w.code)).toContain("PENDING_REPORTS");
    }
    const s = await t.c.ipd.saveSummary(doctor(), { admissionId: adm.id, diagnosis: "Pneumonia", courseInHospital: "IV antibiotics, improved" });
    await t.c.ipd.signSummary(doctor(), adm.id, s.version);
    await expect(t.c.ipd.saveSummary(doctor(), { admissionId: adm.id, diagnosis: "changed" })).rejects.toMatchObject({ code: "SUMMARY_SIGNED" });
    await expect(t.db.$executeRawUnsafe(`UPDATE "DischargeSummary" SET diagnosis = 'x' WHERE "admissionId" = '${adm.id}'`)).rejects.toThrow(/SETU_IMMUTABLE/);
  });
});

describe("nursing", () => {
  it("MAR: no dose without an active order, no double dose, no future time; early/late needs a reason", async () => {
    const p = await makePatient(t, "MAR Patient");
    const b = await bed(general, "G-6");
    const adm = await t.c.ipd.admit(t.actor, { patientId: p.id, bedId: b, idempotencyKey: newKey() });
    const now = new Date();
    const order = await t.c.ipd.orderMedication(doctor(), { admissionId: adm.id, medicineName: "Inj Ceftriaxone 1g", dose: "1 g", route: "IV", times: ["06:00", "18:00"] });
    const morning = istToUtc(istDate(now), 6 * 60);
    const given = new Date(Math.min(now.getTime(), morning.getTime() + 30 * 60_000));
    if (morning.getTime() < now.getTime()) {
      await t.c.ipd.recordDose(t.actor, { orderId: order.id, scheduledAt: morning, givenAt: given, status: "GIVEN", acknowledgedWarnings: [{ code: "EARLY_LATE_DOSE", reason: "ward busy" }] });
      await expect(t.c.ipd.recordDose(t.actor, { orderId: order.id, scheduledAt: morning, givenAt: given, status: "GIVEN", acknowledgedWarnings: [{ code: "EARLY_LATE_DOSE", reason: "x" }] })).rejects.toMatchObject({ code: "DOSE_ALREADY_RECORDED" });
    }
    const yesterdayEvening = istToUtc(addDays(istDate(now), -1), 18 * 60);
    await expect(t.c.ipd.recordDose(t.actor, { orderId: order.id, scheduledAt: yesterdayEvening, givenAt: new Date(yesterdayEvening.getTime() + 3 * 3_600_000), status: "GIVEN", acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "WARNINGS_REQUIRE_REASON" });
    await expect(t.c.ipd.recordDose(t.actor, { orderId: order.id, scheduledAt: yesterdayEvening, givenAt: new Date(now.getTime() + 3_600_000), status: "GIVEN", acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await t.c.ipd.stopMedication(t.actor, order.id);
    await expect(t.c.ipd.recordDose(t.actor, { orderId: order.id, scheduledAt: yesterdayEvening, status: "MISSED", reason: "stopped", acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "NO_ACTIVE_ORDER" });
  });

  it("nursing notes and handovers are append-only", async () => {
    const adm = (await t.c.ipd.active())[0]!;
    await t.c.ipd.addNote(t.actor, { admissionId: adm.id, kind: "HANDOVER", note: "Stable, IV line patent" });
    await expect(t.db.nursingNote.deleteMany({})).rejects.toThrow(/SETU_IMMUTABLE/);
  });
});
