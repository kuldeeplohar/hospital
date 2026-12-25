import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, istDate } from "@/shared/dates";
import { createTestTenant, type TestTenant } from "@/test/db";
import { makePatient } from "@/test/fixtures";
import { newKey } from "@/test/keys";

let t: TestTenant;
beforeAll(async () => {
  t = await createTestTenant("store");
});
afterAll(async () => t?.drop());

const today = () => istDate();

describe("Hospital services", () => {
  it("blood: blocks expired, incompatible and already issued units; warns on group mismatch; issued unit is final", async () => {
    const p = await makePatient(t, "Blood Patient");
    await t.db.patient.update({ where: { id: p.id }, data: { bloodGroup: "B+" } });
    await expect(t.c.store.addBloodUnit(t.actor, { unitNumber: "BU-0", bloodGroup: "O+", component: "PRBC", collectedOn: today(), expiresOn: addDays(today(), -1) })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const good = await t.c.store.addBloodUnit(t.actor, { unitNumber: "BU-1", bloodGroup: "O+", component: "PRBC", collectedOn: addDays(today(), -3), expiresOn: addDays(today(), 30) });
    await expect(t.c.store.addBloodUnit(t.actor, { unitNumber: "BU-1", bloodGroup: "O+", component: "PRBC", collectedOn: today(), expiresOn: addDays(today(), 30) })).rejects.toMatchObject({ code: "BLOOD_UNIT_EXISTS" });
    const old = await t.c.store.addBloodUnit(t.actor, { unitNumber: "BU-2", bloodGroup: "B+", component: "PRBC", collectedOn: addDays(today(), -40), expiresOn: addDays(today(), -1) });
    await expect(t.c.store.issueBlood(t.actor, { unitId: old.id, version: old.version, patientId: p.id, crossmatch: "COMPATIBLE", acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "BLOOD_EXPIRED" });
    await expect(t.c.store.issueBlood(t.actor, { unitId: good.id, version: good.version, patientId: p.id, crossmatch: "INCOMPATIBLE", acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "BLOOD_INCOMPATIBLE" });
    await expect(t.c.store.issueBlood(t.actor, { unitId: good.id, version: good.version, patientId: p.id, crossmatch: "COMPATIBLE", acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "WARNINGS_REQUIRE_REASON" });
    const issued = await t.c.store.issueBlood(t.actor, { unitId: good.id, version: good.version, patientId: p.id, crossmatch: "COMPATIBLE", charge: 150000, acknowledgedWarnings: [{ code: "BLOOD_GROUP_DIFFERS", reason: "O+ PRBC for B+ is permitted by the doctor" }] });
    expect(issued.status).toBe("ISSUED");
    await expect(t.c.store.issueBlood(t.actor, { unitId: good.id, version: issued.version, patientId: p.id, crossmatch: "COMPATIBLE", acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "BLOOD_NOT_IN_STOCK" });
    await expect(t.db.bloodUnit.update({ where: { id: good.id }, data: { status: "AVAILABLE" } })).rejects.toThrow();
    expect(await t.db.charge.count({ where: { sourceType: "blood.issue", sourceId: good.id } })).toBe(1);
    // Database check: an issued unit must carry a compatible crossmatch.
    await expect(t.db.bloodUnit.create({ data: { unitNumber: "BU-X", bloodGroup: "A+", component: "WB", collectedOn: new Date(), expiresOn: new Date(), status: "ISSUED", createdBy: "x" } })).rejects.toThrow();
  });

  it("ambulance: one vehicle cannot be on two trips at once, even in parallel; completion bills the patient", async () => {
    const amb = await t.c.store.addAmbulance(t.actor, { regNumber: "RJ14-AB-1234", kind: "ALS" });
    const p = await makePatient(t, "Ambulance Patient");
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => t.c.store.dispatch(t.actor, { ambulanceId: amb.id, patientId: p.id, pickup: "Station Road", dropAt: "Hospital", idempotencyKey: newKey() })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const trip = (results.find((r) => r.status === "fulfilled") as PromiseFulfilledResult<{ id: string; version: number }>).value;
    const done = await t.c.store.completeTrip(t.actor, { tripId: trip.id, version: trip.version, distanceKm: 12.5, charge: 80000 });
    expect(done.status).toBe("COMPLETED");
    expect(await t.db.charge.count({ where: { sourceType: "ambulance.trip", sourceId: trip.id, unitPricePaise: 80000 } })).toBe(1);
    await expect(t.c.store.completeTrip(t.actor, { tripId: trip.id, version: done.version })).rejects.toMatchObject({ code: "TRIP_CLOSED" });
    // Free again after completion.
    await expect(t.c.store.dispatch(t.actor, { ambulanceId: amb.id, pickup: "Market", dropAt: "Hospital", idempotencyKey: newKey() })).resolves.toMatchObject({ status: "DISPATCHED" });
  });

  it("diet: one running order per admission; only for admitted patients", async () => {
    const ward = await t.c.ipd.createWard(t.actor, { name: "Diet Ward", type: "GENERAL", dailyCharge: 10000 });
    const bed = await t.c.ipd.addBed(t.actor, { wardId: ward.id, code: "D-1" });
    const p = await makePatient(t, "Diet Patient");
    const adm = await t.c.ipd.admit(t.actor, { patientId: p.id, bedId: bed.id, idempotencyKey: newKey() });
    await t.c.store.setDiet(t.actor, { admissionId: adm.id, dietType: "LIQUID" });
    await t.c.store.setDiet(t.actor, { admissionId: adm.id, dietType: "DIABETIC", notes: "No sugar" });
    const active = await t.c.store.activeDiets([adm.id]);
    expect(active.map((d) => d.dietType)).toEqual(["DIABETIC"]);
    expect(await t.c.store.dietHistory(adm.id)).toHaveLength(2);
    await expect(t.db.dietOrder.create({ data: { admissionId: adm.id, dietType: "SOFT", startAt: new Date(), orderedBy: "x" } })).rejects.toThrow();
    await t.c.ipd.discharge(t.actor, { admissionId: adm.id, acknowledgedWarnings: [{ code: "DISCHARGE_WITH_DUES", reason: "test" }] }, new Date(Date.now() + 60_000));
    await expect(t.c.store.setDiet(t.actor, { admissionId: adm.id, dietType: "SOFT" })).rejects.toMatchObject({ code: "NOT_ADMITTED" });
  });

  it("equipment: service-due job flags due and overdue items, is idempotent; service resets the date", async () => {
    const due = await t.c.store.addEquipment(t.actor, { assetTag: "VENT-01", name: "Ventilator", serviceIntervalDays: 90, lastServiceOn: addDays(today(), -85) });
    expect(due.status).toBe("SERVICE_DUE");
    const ok = await t.c.store.addEquipment(t.actor, { assetTag: "MON-01", name: "Monitor", serviceIntervalDays: 180, lastServiceOn: addDays(today(), -10) });
    expect(ok.status).toBe("OK");
    // Ten days later both are re-evaluated by the job.
    const later = addDays(today(), 10);
    expect(await t.c.store.flagServiceDue(t.actor, later)).toBe(1);
    expect(await t.c.store.flagServiceDue(t.actor, later)).toBe(0);
    expect((await t.c.store.equipment()).find((e) => e.id === due.id)?.status).toBe("OVERDUE");
    await expect(t.c.store.recordService(t.actor, { equipmentId: due.id, servicedOn: addDays(today(), 1), cost: 0 })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const serviced = await t.c.store.recordService(t.actor, { equipmentId: due.id, servicedOn: today(), vendor: "Demo Biomedical", cost: 250000 });
    expect(serviced).toMatchObject({ status: "OK", lastServiceOn: today(), nextServiceOn: addDays(today(), 90) });
    const log = (await t.c.store.serviceLogs(due.id))[0]!;
    await expect(t.db.equipmentServiceLog.update({ where: { id: log.id }, data: { costPaise: 1 } })).rejects.toThrow();
  });
});
