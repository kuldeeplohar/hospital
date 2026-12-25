import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, istDate, istToUtc } from "@/shared/dates";
import { createTestTenant, type TestTenant } from "@/test/db";
import { makeDoctor, makePatient, tomorrowAt } from "@/test/fixtures";
import { newKey } from "@/test/keys";

let t: TestTenant;
let doctorId: string;

beforeAll(async () => {
  t = await createTestTenant("appt");
  doctorId = (await makeDoctor(t)).id;
});
afterAll(async () => t?.drop());

const book = (patientId: string, startAt: Date, extra: Partial<{ ack: { code: string; reason: string }[]; key: string; doctor: string }> = {}) =>
  t.c.appointments.book(t.actor, { patientId, doctorId: extra.doctor ?? doctorId, startAt, source: "RECEPTION", reason: undefined, acknowledgedWarnings: extra.ack ?? [], idempotencyKey: extra.key ?? newKey() });

describe("appointments", () => {
  it("50 parallel requests for one slot create exactly one booking (database exclusion constraint)", async () => {
    const patients = await Promise.all(Array.from({ length: 50 }, (_, i) => makePatient(t, `Parallel Patient ${i}`)));
    const startAt = tomorrowAt(10, 0);
    const results = await Promise.allSettled(patients.map((p) => book(p.id, startAt)));
    const ok = results.filter((r) => r.status === "fulfilled");
    const taken = results.filter((r) => r.status === "rejected" && (r.reason as { code?: string }).code === "SLOT_TAKEN");
    expect(ok).toHaveLength(1);
    expect(taken).toHaveLength(49);
    const rows = await t.db.appointment.count({ where: { doctorId, startAt, status: "BOOKED" } });
    expect(rows).toBe(1);
  });

  it("blocks past time, slots outside the schedule, breaks and beyond the booking window", async () => {
    const p = await makePatient(t, "Block Tester");
    await expect(book(p.id, new Date(Date.now() - 60_000))).rejects.toMatchObject({ code: "PAST_TIME" });
    await expect(book(p.id, tomorrowAt(10, 7))).rejects.toMatchObject({ code: "NOT_IN_SCHEDULE" });
    await expect(book(p.id, tomorrowAt(13, 15))).rejects.toMatchObject({ code: "NOT_IN_SCHEDULE" }); // lunch break
    await expect(book(p.id, tomorrowAt(18, 0))).rejects.toMatchObject({ code: "NOT_IN_SCHEDULE" });
    await expect(book(p.id, istToUtc(addDays(istDate(), 40), 600))).rejects.toMatchObject({ code: "BEYOND_WINDOW" });
  });

  it("blocks leave days and holidays, and inactive doctors", async () => {
    const p = await makePatient(t, "Leave Tester");
    const d2 = await makeDoctor(t, { name: "Dr Leave" });
    const day = addDays(istDate(), 3);
    await t.c.schedule.addLeave(t.actor, { doctorId: d2.id, startDate: day, endDate: day, reason: "Conference", acknowledgedWarnings: [] });
    await expect(book(p.id, istToUtc(day, 600), { doctor: d2.id })).rejects.toMatchObject({ code: "DOCTOR_ON_LEAVE" });
    const holiday = addDays(istDate(), 4);
    await t.c.schedule.addHoliday(t.actor, { date: holiday, name: "Festival" });
    await expect(book(p.id, istToUtc(holiday, 600), { doctor: d2.id })).rejects.toMatchObject({ code: "HOLIDAY" });
    const inactive = await makeDoctor(t, { name: "Dr Inactive", active: false });
    await expect(book(p.id, tomorrowAt(11), { doctor: inactive.id })).rejects.toMatchObject({ code: "DOCTOR_INACTIVE" });
  });

  it("leave on a day with bookings is a warning that lists the affected bookings", async () => {
    const p = await makePatient(t, "Affected Patient");
    const d3 = await makeDoctor(t, { name: "Dr Busy" });
    const appt = await book(p.id, istToUtc(addDays(istDate(), 2), 600), { doctor: d3.id });
    const day = addDays(istDate(), 2);
    await expect(t.c.schedule.addLeave(t.actor, { doctorId: d3.id, startDate: day, endDate: day, reason: undefined, acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "WARNINGS_REQUIRE_REASON" });
    const res = await t.c.schedule.addLeave(t.actor, { doctorId: d3.id, startDate: day, endDate: day, reason: undefined, acknowledgedWarnings: [{ code: "LEAVE_HAS_BOOKINGS", reason: "family emergency" }] });
    expect(res.affectedAppointmentIds).toContain(appt.id);
  });

  it("same patient, same doctor, same day needs a reason", async () => {
    const p = await makePatient(t, "Twice Booker");
    await book(p.id, tomorrowAt(11, 0));
    await expect(book(p.id, tomorrowAt(11, 30))).rejects.toMatchObject({ code: "WARNINGS_REQUIRE_REASON" });
    await expect(book(p.id, tomorrowAt(11, 30), { ack: [{ code: "SAME_DAY_DUPLICATE", reason: "second problem" }] })).resolves.toBeTruthy();
  });

  it("double submit with the same idempotency key creates one booking", async () => {
    const p = await makePatient(t, "Double Click");
    const key = newKey();
    const [a, b] = await Promise.all([book(p.id, tomorrowAt(12, 0), { key }), book(p.id, tomorrowAt(12, 0), { key }).catch((e) => e)]);
    const ids = [a, b].filter((x) => x && "id" in x).map((x) => (x as { id: string }).id);
    expect(new Set(ids).size).toBe(1);
  });

  it("5-minute holds block the slot, then are released", async () => {
    const p = await makePatient(t, "Hold Patient");
    const now = new Date();
    const startAt = tomorrowAt(14, 30);
    const hold = await t.c.appointments.hold(t.actor, { doctorId, startAt, source: "WEBSITE" }, now);
    expect(hold.status).toBe("HELD");
    await expect(book(p.id, startAt)).rejects.toMatchObject({ code: "SLOT_TAKEN" });
    // 6 minutes later another patient can take it (expired hold is flipped inside the booking transaction)
    const later = new Date(now.getTime() + 6 * 60_000);
    const appt = await t.c.appointments.book(t.actor, { patientId: p.id, doctorId, startAt, source: "RECEPTION", reason: undefined, acknowledgedWarnings: [], idempotencyKey: newKey() }, later);
    expect(appt.status).toBe("BOOKED");
    await expect(t.c.appointments.confirmHold(t.actor, { holdToken: hold.holdToken!, patientId: p.id }, later)).rejects.toMatchObject({ code: "HOLD_NOT_FOUND" });
  });

  it("confirming a valid hold books it", async () => {
    const p = await makePatient(t, "Hold Confirm");
    const hold = await t.c.appointments.hold(t.actor, { doctorId, startAt: tomorrowAt(15, 0), source: "WHATSAPP" });
    const appt = await t.c.appointments.confirmHold(t.actor, { holdToken: hold.holdToken!, patientId: p.id });
    expect(appt.status).toBe("BOOKED");
    expect(appt.patientId).toBe(p.id);
  });

  it("state machine rejects invalid changes; reschedule cancels the old one", async () => {
    const p = await makePatient(t, "State Patient");
    const appt = await book(p.id, tomorrowAt(15, 30));
    await expect(t.c.appointments.changeStatus(t.actor, { appointmentId: appt.id, version: appt.version, to: "COMPLETED" })).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
    await expect(t.c.appointments.changeStatus(t.actor, { appointmentId: appt.id, version: appt.version, to: "CANCELLED" })).rejects.toMatchObject({ code: "REASON_REQUIRED" });
    const moved = await t.c.appointments.reschedule(t.actor, { appointmentId: appt.id, version: appt.version, startAt: tomorrowAt(16, 0), reason: "patient asked", acknowledgedWarnings: [] });
    expect(moved.rescheduledFromId).toBe(appt.id);
    expect((await t.c.appointments.get(appt.id))?.status).toBe("CANCELLED");
    // the old slot is free again
    const p2 = await makePatient(t, "Takes Old Slot");
    await expect(book(p2.id, tomorrowAt(15, 30))).resolves.toBeTruthy();
  });

  it("free slots exclude taken and break times", async () => {
    // Book its own slot so this test does not depend on another test's result.
    const p = await makePatient(t, "Slot Owner");
    await book(p.id, tomorrowAt(15, 45));
    const date = addDays(istDate(), 1);
    const slots = await t.c.schedule.slots(doctorId, date);
    const taken = slots.find((s) => s.startAt.getTime() === tomorrowAt(15, 45).getTime());
    expect(taken?.available).toBe(false);
    expect(slots.some((s) => s.startAt.getTime() === tomorrowAt(13, 0).getTime())).toBe(false);
  });

  it("schedule blocks overlapping shifts, bad slot length and breaks outside the shift", async () => {
    const d = await makeDoctor(t, { name: "Dr Shifts" });
    await expect(t.c.schedule.addShift(t.actor, { doctorId: d.id, weekday: 1, start: 16 * 60, end: 18 * 60, slotMinutes: 15, breaks: [] })).rejects.toMatchObject({ code: "SHIFT_OVERLAP" });
    await expect(t.c.schedule.addShift(t.actor, { doctorId: d.id, weekday: 1, start: 18 * 60, end: 17 * 60, slotMinutes: 15, breaks: [] })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(t.c.schedule.addShift(t.actor, { doctorId: d.id, weekday: 1, start: 18 * 60, end: 20 * 60, slotMinutes: 4, breaks: [] })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(t.c.schedule.addShift(t.actor, { doctorId: d.id, weekday: 1, start: 18 * 60, end: 20 * 60, slotMinutes: 121, breaks: [] })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(t.c.schedule.addShift(t.actor, { doctorId: d.id, weekday: 1, start: 18 * 60, end: 20 * 60, slotMinutes: 5, breaks: [{ start: 17 * 60, end: 18 * 60 + 30 }] })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(t.c.schedule.addShift(t.actor, { doctorId: d.id, weekday: 1, start: 18 * 60, end: 20 * 60, slotMinutes: 120, breaks: [] })).resolves.toBeTruthy();
  });
});
