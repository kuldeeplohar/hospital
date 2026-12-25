import { addDays, istDate, istToUtc } from "@/shared/dates";
import { newKey } from "./keys";
import type { TestTenant } from "./db";

export async function makeDoctor(t: TestTenant, overrides: Partial<{ name: string; bookingWindowDays: number; active: boolean; fee: number }> = {}) {
  const doctor = await t.c.schedule.saveDoctor(t.actor, {
    doctorId: undefined, version: undefined, name: overrides.name ?? "Dr Asha Verma", staffId: undefined, departmentId: undefined,
    qualification: "MBBS", specialization: "General", registrationNo: undefined, room: "2", bio: undefined,
    consultationFee: overrides.fee ?? 50000, followUpFee: 30000, defaultSlotMinutes: 15, bookingWindowDays: overrides.bookingWindowDays ?? 30,
    showOnWebsite: true, active: overrides.active ?? true,
  });
  for (let weekday = 0; weekday < 7; weekday++) {
    await t.c.schedule.addShift(t.actor, { doctorId: doctor.id, weekday, start: 9 * 60, end: 17 * 60, slotMinutes: 15, breaks: [{ start: 13 * 60, end: 14 * 60 }] });
  }
  return doctor;
}

export async function makePatient(t: TestTenant, name = "Ramesh Kumar", phone?: string) {
  return t.c.patients.register(t.actor, {
    name, gender: "MALE", dob: "1980-05-10", ageYears: undefined, phone: phone ?? `+9198${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`,
    phoneMissingReason: undefined, email: undefined, address: undefined, city: undefined, pincode: undefined, bloodGroup: undefined,
    abhaNumber: undefined, guardianName: undefined, guardianRelation: undefined, notes: undefined, familyOfPatientId: undefined,
    familyRelation: undefined, allergies: [], acknowledgedWarnings: [{ code: "DUPLICATE_SUSPECT", reason: "test data" }], idempotencyKey: newKey(),
  });
}

export function tomorrowAt(hour: number, minute = 0) {
  return istToUtc(addDays(istDate(), 1), hour * 60 + minute);
}
