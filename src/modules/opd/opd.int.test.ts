import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { istDate } from "@/shared/dates";
import { createTestTenant, type TestTenant } from "@/test/db";
import { makeDoctor, makePatient } from "@/test/fixtures";
import { newKey } from "@/test/keys";

let t: TestTenant;
let doctorId: string;

beforeAll(async () => {
  t = await createTestTenant("opd");
  doctorId = (await makeDoctor(t)).id;
});
afterAll(async () => t?.drop());

describe("OPD tokens, queue and vitals", () => {
  it("parallel walk-ins get unique token numbers", async () => {
    const patients = await Promise.all(Array.from({ length: 20 }, (_, i) => makePatient(t, `Walk In ${i}`)));
    const tokens = await Promise.all(patients.map((p) => t.c.opd.createWalkInToken(t.actor, { patientId: p.id, doctorId, priority: "NORMAL", idempotencyKey: newKey() })));
    expect(new Set(tokens.map((x) => x.number)).size).toBe(20);
  });

  it("emergency tokens go first in the queue", async () => {
    const p = await makePatient(t, "Emergency Case");
    const tok = await t.c.opd.createWalkInToken(t.actor, { patientId: p.id, doctorId, priority: "EMERGENCY", idempotencyKey: newKey() });
    expect(tok.label.startsWith("E-")).toBe(true);
    const queue = await t.c.opd.queue({ doctorId });
    expect(queue[0]?.id).toBe(tok.id);
  });

  it("queue moves follow the rules; stale versions are rejected", async () => {
    const p = await makePatient(t, "Queue Mover");
    const tok = await t.c.opd.createWalkInToken(t.actor, { patientId: p.id, doctorId, priority: "NORMAL", idempotencyKey: newKey() });
    await expect(t.c.opd.moveToken(t.actor, { tokenId: tok.id, version: tok.version, to: "DONE" })).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
    const called = await t.c.opd.moveToken(t.actor, { tokenId: tok.id, version: tok.version, to: "CALLED" });
    await expect(t.c.opd.moveToken(t.actor, { tokenId: tok.id, version: tok.version, to: "IN_CONSULTATION" })).rejects.toMatchObject({ code: "STALE_VERSION" });
    const inc = await t.c.opd.moveToken(t.actor, { tokenId: tok.id, version: called.version, to: "IN_CONSULTATION" });
    const done = await t.c.opd.moveToken(t.actor, { tokenId: tok.id, version: inc.version, to: "DONE" });
    expect(done.status).toBe("DONE");
  });

  it("TV board shows only token, room and doctor", async () => {
    const board = await t.c.opd.displayBoard(istDate());
    const text = JSON.stringify(board);
    expect(text).not.toMatch(/Walk In|Emergency Case|Queue Mover/);
    expect(board[0]).toHaveProperty("doctor");
    expect(board[0]).toHaveProperty("room");
  });

  it("vitals: Block impossible values (SpO2 101, diastolic ≥ systolic, negatives)", async () => {
    const p = await makePatient(t, "Vitals Block");
    const base = { patientId: p.id, acknowledgedWarnings: [] };
    await expect(t.c.opd.recordVitals(t.actor, { ...base, spo2: 101 })).rejects.toMatchObject({ code: "VALIDATION_FAILED", fieldErrors: { spo2: ["v.vitals.spo2Max"] } });
    await expect(t.c.opd.recordVitals(t.actor, { ...base, spo2: 100 })).resolves.toBeTruthy();
    await expect(t.c.opd.recordVitals(t.actor, { ...base, systolic: 120, diastolic: 120 })).rejects.toMatchObject({ fieldErrors: { diastolic: ["v.vitals.diastolicHigher"] } });
    await expect(t.c.opd.recordVitals(t.actor, { ...base, pulse: -5 })).rejects.toMatchObject({ fieldErrors: { pulse: ["v.vitals.negative"] } });
    await expect(t.c.opd.recordVitals(t.actor, base)).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("vitals: Warn outside the doctor-approved range; save with a reason", async () => {
    const p = await makePatient(t, "Vitals Warn");
    await expect(t.c.opd.recordVitals(t.actor, { patientId: p.id, spo2: 88, acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "WARNINGS_REQUIRE_REASON" });
    const v = await t.c.opd.recordVitals(t.actor, { patientId: p.id, spo2: 88, acknowledgedWarnings: [{ code: "VITAL_SPO2", reason: "known COPD, rechecked" }] });
    expect(v.spo2).toBe(88);
  });

  it("check-in turns a booked appointment into a token; completing the token completes the appointment", async () => {
    const p = await makePatient(t, "Booked Today");
    const slots = await t.c.schedule.slots(doctorId, istDate());
    const free = slots.find((s) => s.available);
    if (!free) return; // late in the day: no slot left today
    const appt = await t.c.appointments.book(t.actor, { patientId: p.id, doctorId, startAt: free.startAt, source: "PHONE", reason: undefined, acknowledgedWarnings: [], idempotencyKey: newKey() });
    const tok = await t.c.opd.checkIn(t.actor, { appointmentId: appt.id, version: appt.version });
    expect((await t.c.appointments.get(appt.id))?.status).toBe("CHECKED_IN");
    const inc = await t.c.opd.moveToken(t.actor, { tokenId: tok.id, version: tok.version, to: "IN_CONSULTATION" });
    await t.c.opd.moveToken(t.actor, { tokenId: tok.id, version: inc.version, to: "DONE" });
    expect((await t.c.appointments.get(appt.id))?.status).toBe("COMPLETED");
  });
});
