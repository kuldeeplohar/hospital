import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { actorWith, createTestTenant, type TestTenant } from "@/test/db";
import { makePatient } from "@/test/fixtures";
import { newKey } from "@/test/keys";

let t: TestTenant;
beforeAll(async () => {
  t = await createTestTenant("er");
});
afterAll(async () => t?.drop());

const reg = (extra: Record<string, unknown> = {}) => t.c.emergency.register(t.actor, { gender: "MALE", idempotencyKey: newKey(), ...extra });

describe("Emergency", () => {
  it("treat first, register later: unknown patient's ER data survives identification by merge", async () => {
    const key = newKey();
    const c = await t.c.emergency.register(t.actor, { gender: "MALE", approxAgeYears: 35, description: "road accident", complaint: "head injury", idempotencyKey: key });
    const again = await t.c.emergency.register(t.actor, { gender: "MALE", approxAgeYears: 35, description: "road accident", complaint: "head injury", idempotencyKey: key });
    expect(again.id).toBe(c.id); // double tap: one case, one unknown patient
    const unknown = await t.c.patients.get(c.patientId);
    expect(unknown.isUnknown).toBe(true);
    const triaged = await t.c.emergency.triage(t.actor, { caseId: c.id, version: c.version, level: "RED" });
    await t.c.emergency.startTreatment(t.actor, { caseId: c.id, version: triaged.version });
    await t.c.emergency.recordMonitoring(t.actor, { encounterId: c.encounterId, pulse: 88, systolic: 120, diastolic: 80, spo2: 97, gcs: 14, acknowledgedWarnings: [] });
    await t.c.emergency.fileMlc(t.actor, { caseId: c.id, incident: "Two-wheeler accident on highway", injuries: "Laceration over scalp 4 cm" });

    // Identified later as an existing registered patient: merge the unknown record into the real one.
    const real = await makePatient(t, "Identified Later");
    await t.c.patients.merge(t.actor, { sourceId: unknown.id, targetId: real.id, reason: "identified by family" });
    const cases = await t.c.emergency.forPatient(real.id);
    expect(cases.map((x) => x.id)).toContain(c.id);
    expect(await t.c.emergency.monitoring(c.encounterId)).toHaveLength(1);
    expect((await t.c.emergency.mlc(c.id))?.injuries).toContain("Laceration");
  });

  it("MLC is filed once and never edited; corrections are addenda", async () => {
    const c = await reg();
    await t.c.emergency.fileMlc(t.actor, { caseId: c.id, policeStation: "Kotwali", incident: "Assault reported", injuries: "Bruise on left arm" });
    await expect(t.c.emergency.fileMlc(t.actor, { caseId: c.id, incident: "again", injuries: "again" })).rejects.toMatchObject({ code: "MLC_EXISTS" });
    const m = (await t.c.emergency.mlc(c.id))!;
    await expect(t.db.mlcRecord.update({ where: { id: m.id }, data: { injuries: "changed" } })).rejects.toThrow();
    await expect(t.db.mlcRecord.delete({ where: { id: m.id } })).rejects.toThrow();
    await t.c.emergency.addMlcAddendum(t.actor, { caseId: c.id, note: "X-ray: no fracture" });
    expect((await t.c.emergency.mlc(c.id))!.addenda).toHaveLength(1);
    await expect(t.c.emergency.fileMlc(t.actor, { caseId: c.id, informedAt: new Date(Date.now() + 3_600_000).toISOString(), incident: "x y z", injuries: "x y z" })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("monitoring chart blocks impossible values and future times, warns out of range, is append-only", async () => {
    const c = await reg();
    const rec = (v: Record<string, unknown>) => t.c.emergency.recordMonitoring(t.actor, { encounterId: c.encounterId, acknowledgedWarnings: [], ...v });
    await expect(rec({ spo2: 101 })).rejects.toMatchObject({ fieldErrors: { spo2: ["v.vitals.spo2Max"] } });
    await expect(rec({ systolic: 80, diastolic: 90 })).rejects.toMatchObject({ fieldErrors: { diastolic: ["v.vitals.diastolicHigher"] } });
    await expect(rec({ gcs: 2 })).rejects.toMatchObject({ fieldErrors: { gcs: ["v.vitals.impossible"] } });
    await expect(rec({ pulse: 80, recordedAt: new Date(Date.now() + 3_600_000).toISOString() })).rejects.toMatchObject({ fieldErrors: { recordedAt: ["v.date.future"] } });
    await expect(rec({})).rejects.toMatchObject({ fieldErrors: { _form: ["v.vitals.empty"] } });
    await expect(rec({ spo2: 82 })).rejects.toMatchObject({ code: "WARNINGS_REQUIRE_REASON" });
    const row = await rec({ spo2: 82, acknowledgedWarnings: [{ code: "VITAL_SPO2", reason: "on oxygen, doctor informed" }] });
    await expect(t.db.monitoringEntry.update({ where: { id: row.id }, data: { spo2: 99 } })).rejects.toThrow();
  });

  it("board shows untriaged first, then by severity; one open case per patient; ADMITTED outcome admits", async () => {
    const p1 = await makePatient(t, "Green Case");
    const p2 = await makePatient(t, "Red Case");
    const p3 = await makePatient(t, "Not Triaged");
    const g = await reg({ patientId: p1.id });
    const r = await reg({ patientId: p2.id });
    const n = await reg({ patientId: p3.id });
    await t.c.emergency.triage(t.actor, { caseId: g.id, version: g.version, level: "GREEN" });
    await t.c.emergency.triage(t.actor, { caseId: r.id, version: r.version, level: "RED" });
    const ids = (await t.c.emergency.board()).map((x) => x.id);
    expect(ids.indexOf(n.id)).toBeLessThan(ids.indexOf(r.id));
    expect(ids.indexOf(r.id)).toBeLessThan(ids.indexOf(g.id));
    await expect(reg({ patientId: p1.id })).rejects.toMatchObject({ code: "ER_ALREADY_OPEN" });

    const ward = await t.c.ipd.createWard(t.actor, { name: "ER Obs", type: "EMERGENCY", dailyCharge: 50000 });
    const bed = await t.c.ipd.addBed(t.actor, { wardId: ward.id, code: "OBS-1" });
    const fresh = await t.c.emergency.get(r.id);
    await expect(t.c.emergency.close(t.actor, { caseId: r.id, version: fresh.version, outcome: "ADMITTED", idempotencyKey: newKey() })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const noAdmit = actorWith(t.actor, ["emergency.view", "emergency.triage"]);
    await expect(t.c.emergency.close(noAdmit, { caseId: r.id, version: fresh.version, outcome: "ADMITTED", bedId: bed.id, idempotencyKey: newKey() })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const closed = await t.c.emergency.close(t.actor, { caseId: r.id, version: fresh.version, outcome: "ADMITTED", bedId: bed.id, idempotencyKey: newKey() });
    expect(closed.status).toBe("CLOSED");
    expect((await t.c.ipd.get(closed.admissionId!)).status).toBe("ADMITTED");
    await expect(t.c.emergency.triage(t.actor, { caseId: r.id, version: closed.version, level: "RED" })).rejects.toMatchObject({ code: "ER_CLOSED" });
    // A closed case frees the patient for a new visit.
    const g2 = await t.c.emergency.get(g.id);
    await t.c.emergency.close(t.actor, { caseId: g.id, version: g2.version, outcome: "DISCHARGED", idempotencyKey: newKey() });
    await expect(reg({ patientId: p1.id })).resolves.toMatchObject({ status: "WAITING" });
  });
});
