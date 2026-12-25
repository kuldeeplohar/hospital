import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ALL_PERMISSIONS, DEFAULT_ROLES } from "@/modules/registry";
import { actorWith, createTestTenant, type TestTenant } from "@/test/db";
import { makePatient } from "@/test/fixtures";
import { newKey } from "@/test/keys";

let t: TestTenant;
let hbId: string;
let urineId: string;
const labTech = () => actorWith(t.actor, DEFAULT_ROLES.find((r) => r.key === "lab")!.permissions.filter((p) => p !== "lab.approve"), { roleKeys: ["lab"] });
const pathologist = () => actorWith(t.actor, ALL_PERMISSIONS, { roleKeys: ["lab"] });

beforeAll(async () => {
  t = await createTestTenant("lab");
  const hb = await t.c.lab.saveTest(t.actor, { code: "HB", name: "Haemoglobin", sampleType: "Blood", valueType: "NUMBER", unit: "g/dL", options: [], price: 15000, active: true });
  hbId = hb.id;
  const range = await t.c.lab.addRange(t.actor, { testId: hb.id, minAgeYears: 0, maxAgeYears: 120, low: 12, high: 16, criticalLow: 7, criticalHigh: 20 });
  await t.c.lab.approveRange(pathologist(), range.id, hb.id);
  urineId = (await t.c.lab.saveTest(t.actor, { code: "UPREG", name: "Urine test", sampleType: "Urine", valueType: "OPTION", unit: undefined, options: ["Positive", "Negative"], price: 10000, active: true })).id;
});
afterAll(async () => t?.drop());

async function newOrder(name: string) {
  const p = await makePatient(t, name);
  const o = await t.c.lab.order(t.actor, { patientId: p.id, testIds: [hbId, urineId], idempotencyKey: newKey() });
  return { patient: p, order: await t.c.lab.get(o.id) };
}

describe("laboratory", () => {
  it("ordering adds LAB charges to the visit", async () => {
    const { order } = await newOrder("Lab Charge Patient");
    const charges = await t.c.billing.pendingCharges({ encounterId: order.encounterId });
    expect(charges.filter((c) => c.category === "LAB").map((c) => c.unitPricePaise).sort()).toEqual([10000, 15000]);
  });

  it("blocks a result without a collected sample and a wrong type of value", async () => {
    const { order } = await newOrder("Lab Block Patient");
    const hb = order.tests.find((x) => x.testId === hbId)!;
    await expect(t.c.lab.enterResult(labTech(), { orderTestId: hb.id, value: "13", acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "NO_SAMPLE" });
    await t.c.lab.collect(labTech(), { orderId: order.id, orderTestIds: order.tests.map((x) => x.id), sampleType: "Blood" });
    await expect(t.c.lab.enterResult(labTech(), { orderTestId: hb.id, value: "thirteen", acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const ur = order.tests.find((x) => x.testId === urineId)!;
    await expect(t.c.lab.enterResult(labTech(), { orderTestId: ur.id, value: "Maybe", acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("an unapproved report cannot reach a patient (service, database trigger and link)", async () => {
    const { order } = await newOrder("Unapproved Patient");
    await t.c.lab.collect(labTech(), { orderId: order.id, orderTestIds: order.tests.map((x) => x.id), sampleType: "Blood" });
    for (const ot of order.tests) await t.c.lab.enterResult(labTech(), { orderTestId: ot.id, value: ot.testId === hbId ? "13.5" : "Negative", acknowledgedWarnings: [] });
    await expect(t.c.lab.deliver(labTech(), { orderId: order.id, channel: "WHATSAPP" })).rejects.toMatchObject({ code: "NOT_APPROVED" });
    // Even a direct insert is refused by the database.
    await expect(t.db.reportDelivery.create({ data: { kind: "LAB", orderId: order.id, channel: "PRINT", createdBy: "x" } })).rejects.toThrow(/SETU_NOT_APPROVED/);
    expect(await t.db.outboxMessage.count({ where: { dedupeKey: `report:${order.id}` } })).toBe(0);
    // A lab technician without lab.approve cannot approve.
    const fresh = await t.c.lab.get(order.id);
    await expect(t.c.lab.approve(labTech(), { orderId: order.id, version: fresh.version })).rejects.toMatchObject({ code: "NOT_AUTHORISED" });
    await t.c.lab.approve(pathologist(), { orderId: order.id, version: fresh.version });
    await t.c.lab.deliver(labTech(), { orderId: order.id, channel: "PRINT" });
    expect(await t.db.reportDelivery.count({ where: { orderId: order.id } })).toBe(1);
  });

  it("critical values warn, must be acknowledged before approval; approved results are final", async () => {
    const { order } = await newOrder("Critical Patient");
    await t.c.lab.collect(labTech(), { orderId: order.id, orderTestIds: order.tests.map((x) => x.id), sampleType: "Blood" });
    const hb = order.tests.find((x) => x.testId === hbId)!;
    await expect(t.c.lab.enterResult(labTech(), { orderTestId: hb.id, value: "6.1", acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "WARNINGS_REQUIRE_REASON" });
    await t.c.lab.enterResult(labTech(), { orderTestId: hb.id, value: "6.1", acknowledgedWarnings: [{ code: "CRITICAL_VALUE", reason: "repeated, same" }] });
    await t.c.lab.enterResult(labTech(), { orderTestId: order.tests.find((x) => x.testId === urineId)!.id, value: "Positive", acknowledgedWarnings: [] });
    let fresh = await t.c.lab.get(order.id);
    expect(fresh.tests.find((x) => x.id === hb.id)!.result!.flag).toBe("CRITICAL_LOW");
    await expect(t.c.lab.approve(pathologist(), { orderId: order.id, version: fresh.version })).rejects.toMatchObject({ code: "CRITICAL_NOT_ACKED" });
    await t.c.lab.acknowledgeCritical(pathologist(), hb.id);
    fresh = await t.c.lab.get(order.id);
    await t.c.lab.approve(pathologist(), { orderId: order.id, version: fresh.version });
    await expect(t.db.$executeRawUnsafe(`UPDATE "LabResult" SET "valueNumber" = 13 WHERE "orderTestId" = '${hb.id}'`)).rejects.toThrow(/SETU_IMMUTABLE/);
  });

  it("large change from the last result warns", async () => {
    const p = await makePatient(t, "Trend Patient");
    for (const value of ["14", "6.5"]) {
      const o = await t.c.lab.order(t.actor, { patientId: p.id, testIds: [hbId], idempotencyKey: newKey() });
      const order = await t.c.lab.get(o.id);
      await t.c.lab.collect(labTech(), { orderId: order.id, orderTestIds: [order.tests[0]!.id], sampleType: "Blood" });
      if (value === "14") {
        await t.c.lab.enterResult(labTech(), { orderTestId: order.tests[0]!.id, value, acknowledgedWarnings: [] });
        await t.c.lab.approve(pathologist(), { orderId: order.id, version: (await t.c.lab.get(order.id)).version });
      } else {
        try {
          await t.c.lab.enterResult(labTech(), { orderTestId: order.tests[0]!.id, value, acknowledgedWarnings: [] });
          expect.fail("should warn");
        } catch (e) {
          expect(((e as { warnings: { code: string }[] }).warnings).map((w) => w.code)).toContain("BIG_CHANGE");
        }
      }
    }
  });

  it("only approved reference ranges are used", async () => {
    const t2 = await t.c.lab.saveTest(t.actor, { code: "GLU", name: "Glucose", sampleType: "Blood", valueType: "NUMBER", unit: "mg/dL", options: [], price: 5000, active: true });
    await t.c.lab.addRange(t.actor, { testId: t2.id, minAgeYears: 0, maxAgeYears: 120, low: 70, high: 110, criticalLow: null, criticalHigh: null });
    const p = await makePatient(t, "Range Patient");
    const o = await t.c.lab.order(t.actor, { patientId: p.id, testIds: [t2.id], idempotencyKey: newKey() });
    const order = await t.c.lab.get(o.id);
    expect(order.tests[0]!.range).toBeNull(); // not yet approved by the lab
  });
});

describe("radiology", () => {
  it("cannot be delivered before approval; approval needs a report", async () => {
    const p = await makePatient(t, "Xray Patient");
    const o = await t.c.radiology.order(t.actor, { patientId: p.id, modality: "XRAY", studyName: "Chest PA", price: 40000 });
    await expect(t.c.radiology.deliver(t.actor, { orderId: o.id, channel: "PRINT" })).rejects.toMatchObject({ code: "NOT_APPROVED" });
    let r = await t.c.radiology.get(o.id);
    await expect(t.c.radiology.approve(pathologist(), { orderId: o.id, version: r.version })).rejects.toMatchObject({ code: "NO_REPORT" });
    await t.c.radiology.report(pathologist(), { orderId: o.id, version: r.version, reportText: "Lungs clear. No active lesion." });
    r = await t.c.radiology.get(o.id);
    await t.c.radiology.approve(pathologist(), { orderId: o.id, version: r.version });
    await t.c.radiology.deliver(pathologist(), { orderId: o.id, channel: "PRINT" });
    await expect(t.db.$executeRawUnsafe(`UPDATE "RadiologyOrder" SET "reportText" = 'x' WHERE id = '${o.id}'`)).rejects.toThrow(/SETU_IMMUTABLE/);
  });
});
