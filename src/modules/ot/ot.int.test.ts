import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { actorWith, createTestTenant, type TestTenant } from "@/test/db";
import { makeDoctor, makePatient, tomorrowAt } from "@/test/fixtures";
import { newKey } from "@/test/keys";
import { CHECKLIST } from "./domain/types";

let t: TestTenant;
let room1: string;
let room2: string;
let surgeon: string;
let surgeon2: string;
let anaes: string;

beforeAll(async () => {
  t = await createTestTenant("ot");
  room1 = (await t.c.ot.createRoom(t.actor, { name: "OT-1" })).id;
  room2 = (await t.c.ot.createRoom(t.actor, { name: "OT-2" })).id;
  surgeon = (await makeDoctor(t, { name: "Dr Surgeon One" })).id;
  surgeon2 = (await makeDoctor(t, { name: "Dr Surgeon Two" })).id;
  anaes = (await makeDoctor(t, { name: "Dr Anaes" })).id;
});
afterAll(async () => t?.drop());

const at = (h: number, m = 0) => tomorrowAt(h, m).toISOString();
async function book(patientId: string, o: Partial<{ roomId: string; surgeonId: string; anaesthetistId: string; start: string; duration: number; emergency: boolean; charge: number }> = {}) {
  return t.c.ot.scheduleSurgery(t.actor, {
    patientId, roomId: o.roomId ?? room1, surgeonId: o.surgeonId ?? surgeon, anaesthetistId: o.anaesthetistId, procedure: "Appendectomy",
    emergency: o.emergency ?? false, start: o.start ?? at(10), durationMinutes: o.duration ?? 60, charge: o.charge, idempotencyKey: newKey(),
  });
}
const allTrue = (phase: keyof typeof CHECKLIST) => Object.fromEntries(CHECKLIST[phase].map((k) => [k, true]));

describe("Operation theatre", () => {
  it("refuses room, surgeon and anaesthetist double booking in the database; 10 parallel bookings → one", async () => {
    const p = await makePatient(t, "OT Conflict");
    const s = await book(p.id, { anaesthetistId: anaes, start: at(8), duration: 90 });
    await expect(book(p.id, { surgeonId: surgeon2, start: at(9) })).rejects.toMatchObject({ code: "OT_ROOM_BUSY" });
    await expect(book(p.id, { roomId: room2, start: at(9) })).rejects.toMatchObject({ code: "OT_SURGEON_BUSY" });
    await expect(book(p.id, { roomId: room2, surgeonId: surgeon2, anaesthetistId: anaes, start: at(9) })).rejects.toMatchObject({ code: "OT_ANAESTHETIST_BUSY" });
    await expect(book(p.id, { surgeonId: anaes, anaesthetistId: anaes, start: at(15) })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(book(p.id, { start: new Date(Date.now() - 3_600_000).toISOString() })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    // Back-to-back is fine ([start, end) ranges).
    await expect(book(p.id, { start: at(9, 30) })).resolves.toMatchObject({ status: "SCHEDULED" });
    // Cancelling frees the room.
    await t.c.ot.cancel(t.actor, { surgeryId: s.id, version: s.version, reason: "patient unfit" });
    await expect(book(p.id, { roomId: room1, surgeonId: surgeon2, start: at(8) })).resolves.toMatchObject({ status: "SCHEDULED" });

    const racers = await Promise.all(Array.from({ length: 10 }, (_, i) => makePatient(t, `OT Racer ${i}`)));
    const results = await Promise.allSettled(racers.map((r) => book(r.id, { roomId: room2, surgeonId: surgeon2, start: at(18) })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("start needs sign-in and time-out; emergency override needs permission and a reason; missing consent warns", async () => {
    const p = await makePatient(t, "OT Start");
    let s = await book(p.id, { start: at(12), duration: 30 });
    await expect(t.c.ot.start(t.actor, { surgeryId: s.id, version: s.version, acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "OT_CHECKLIST_INCOMPLETE" });
    s = await t.c.ot.updateChecklist(t.actor, { surgeryId: s.id, version: s.version, phase: "signIn", items: allTrue("signIn") });
    s = await t.c.ot.updateChecklist(t.actor, { surgeryId: s.id, version: s.version, phase: "timeOut", items: { ...allTrue("timeOut"), antibioticGiven: false } });
    await expect(t.c.ot.start(t.actor, { surgeryId: s.id, version: s.version, acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "OT_CHECKLIST_INCOMPLETE" });
    s = await t.c.ot.updateChecklist(t.actor, { surgeryId: s.id, version: s.version, phase: "timeOut", items: allTrue("timeOut") });
    // No consent: a staff member without override permission is blocked; the authorised doctor must give a reason.
    const nurse = actorWith(t.actor, ["ot.view", "ot.notes"]);
    await expect(t.c.ot.start(nurse, { surgeryId: s.id, version: s.version, acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "OT_CONSENT_NEEDED" });
    await expect(t.c.ot.start(t.actor, { surgeryId: s.id, version: s.version, acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "WARNINGS_REQUIRE_REASON" });
    s = await t.c.ot.recordConsent(t.actor, { surgeryId: s.id, version: s.version, consentBy: "Meena Devi", relation: "Wife", witness: "Sister Rekha" });
    expect(s.consentTextVersion).toBe("draft-1");
    s = await t.c.ot.start(nurse, { surgeryId: s.id, version: s.version, acknowledgedWarnings: [] });
    expect(s.status).toBe("IN_PROGRESS");

    // Emergency: incomplete checklist and no consent, override by an authorised doctor with reasons.
    const e = await book(p.id, { roomId: room2, surgeonId: surgeon2, emergency: true, start: new Date(Date.now() - 10 * 60_000).toISOString(), duration: 60 });
    await expect(t.c.ot.start(nurse, { surgeryId: e.id, version: e.version, overrideReason: "bleeding", acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "OT_CHECKLIST_INCOMPLETE" });
    await expect(t.c.ot.start(t.actor, { surgeryId: e.id, version: e.version, acknowledgedWarnings: [] })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const started = await t.c.ot.start(t.actor, { surgeryId: e.id, version: e.version, overrideReason: "Ruptured spleen, no time", acknowledgedWarnings: [{ code: "NO_CONSENT", reason: "patient unconscious, no relative" }] });
    expect(started.overrideReason).toContain("Ruptured");
  });

  it("completion needs sign-out; charges reach the admission's bill; signed note and closed surgery are final", async () => {
    const p = await makePatient(t, "OT Bill");
    const ward = await t.c.ipd.createWard(t.actor, { name: "Surgical", type: "GENERAL", dailyCharge: 100000 });
    const bed = await t.c.ipd.addBed(t.actor, { wardId: ward.id, code: "S-1" });
    const adm = await t.c.ipd.admit(t.actor, { patientId: p.id, bedId: bed.id, idempotencyKey: newKey() });
    const admission = await t.c.ipd.get(adm.id);
    let s = await book(p.id, { start: at(20), duration: 60, charge: 25000 });
    expect(s.encounterId).toBe(admission.encounterId);
    for (const phase of ["signIn", "timeOut"] as const) s = await t.c.ot.updateChecklist(t.actor, { surgeryId: s.id, version: s.version, phase, items: allTrue(phase) });
    s = await t.c.ot.recordConsent(t.actor, { surgeryId: s.id, version: s.version, consentBy: "Self", relation: "Self" });
    s = await t.c.ot.start(t.actor, { surgeryId: s.id, version: s.version, acknowledgedWarnings: [] });
    await t.c.ot.addConsumable(t.actor, { surgeryId: s.id, itemName: "Suture 2-0", quantity: 2, unitPrice: 15000 });
    s = await t.c.ot.get(s.id);
    await expect(t.c.ot.complete(t.actor, { surgeryId: s.id, version: s.version })).rejects.toMatchObject({ code: "OT_SIGNOUT_INCOMPLETE" });
    s = await t.c.ot.updateChecklist(t.actor, { surgeryId: s.id, version: s.version, phase: "signOut", items: allTrue("signOut") });
    s = await t.c.ot.saveNote(t.actor, { surgeryId: s.id, version: s.version, note: "Appendix removed. No complications." });
    s = await t.c.ot.signNote(t.actor, { surgeryId: s.id, version: s.version });
    await expect(t.c.ot.saveNote(t.actor, { surgeryId: s.id, version: s.version, note: "changed" })).rejects.toMatchObject({ code: "OT_NOTE_SIGNED" });
    await expect(t.db.surgery.update({ where: { id: s.id }, data: { operativeNote: "changed" } })).rejects.toThrow();
    s = await t.c.ot.complete(t.actor, { surgeryId: s.id, version: s.version });
    await t.c.ot.complete(t.actor, { surgeryId: s.id, version: s.version }).catch(() => undefined);
    const charges = await t.db.charge.findMany({ where: { encounterId: admission.encounterId, category: "OT" } });
    expect(charges.reduce((a, c) => a + c.quantity * c.unitPricePaise, 0)).toBe(25000 + 2 * 15000);
    await expect(t.db.surgery.update({ where: { id: s.id }, data: { status: "SCHEDULED" } })).rejects.toThrow();
    await expect(t.db.surgeryConsumable.deleteMany({ where: { surgeryId: s.id } })).rejects.toThrow();
  });
});
