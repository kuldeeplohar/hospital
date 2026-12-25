"use server";
import { z } from "zod";
import { namesLookSimilar } from "@/modules/patients/domain/types";
import { BlockedError } from "@/shared/errors";
import { publicAction } from "@/shared/public-action";
import { f } from "@/shared/validation/fields";

async function bookingOn(services: Parameters<Parameters<typeof publicAction>[2]>[1]["services"]) {
  const w = await services.settings.get("website");
  if (!w.onlineBooking) throw new BlockedError("BOOKING_OFF", "site.bookingOff");
}

export const publicSlotsAction = publicAction(
  "site.slots",
  { module: "website", limit: { max: 120, windowSeconds: 600 }, schema: z.strictObject({ doctorId: f.uuid(), date: f.isoDate() }) },
  async (input, { services }) => {
    await bookingOn(services);
    const doctor = await services.schedule.getDoctor(input.doctorId);
    if (!doctor.showOnWebsite || !doctor.active) throw new BlockedError("NOT_FOUND", "errors.notFound");
    return (await services.schedule.slots(input.doctorId, input.date)).filter((s) => s.available).map((s) => s.startAt.toISOString());
  },
);

/** Holds the chosen slot for 5 minutes while the patient types their details. */
export const publicHoldAction = publicAction(
  "site.hold",
  { module: "website", write: true, limit: { max: 20, windowSeconds: 3600 }, schema: z.strictObject({ doctorId: f.uuid(), startAt: z.iso.datetime({ offset: true }) }) },
  async (input, { services, actor }) => {
    await bookingOn(services);
    const doctor = await services.schedule.getDoctor(input.doctorId);
    if (!doctor.showOnWebsite) throw new BlockedError("NOT_FOUND", "errors.notFound");
    const hold = await services.appointments.hold(actor, { doctorId: input.doctorId, startAt: new Date(input.startAt), source: "WEBSITE" });
    return { holdToken: hold.holdToken!, expiresAt: hold.holdExpiresAt!.toISOString() };
  },
);

export const publicConfirmAction = publicAction(
  "site.confirm",
  {
    module: "website", write: true, limit: { max: 10, windowSeconds: 3600 },
    schema: z.strictObject({
      holdToken: z.string().regex(/^[a-f0-9]{32}$/), name: f.name(), phone: f.mobile(), ageYears: f.int(0, 120), gender: z.enum(["MALE", "FEMALE", "OTHER"]),
      consent: z.literal(true, { error: "site.consentRequired" }),
    }),
  },
  async (input, { services, actor }) => {
    await bookingOn(services);
    const existing = (await services.patients.search({ q: input.phone.slice(-10), limit: 20 })).items.filter((p) => p.phone === input.phone && namesLookSimilar(p.name, input.name));
    const patient = existing[0]
      ? existing[0]
      : await services.patients.register(actor, {
          name: input.name, gender: input.gender, dob: undefined, ageYears: input.ageYears, phone: input.phone, phoneMissingReason: undefined, email: undefined,
          address: undefined, city: undefined, pincode: undefined, bloodGroup: undefined, abhaNumber: undefined, guardianName: undefined, guardianRelation: undefined,
          notes: "Registered via website", familyOfPatientId: undefined, familyRelation: undefined, allergies: [],
          acknowledgedWarnings: [{ code: "DUPLICATE_SUSPECT", reason: "Website booking; staff to review" }, { code: "CHILD_NO_GUARDIAN", reason: "Booked online by family" }],
          idempotencyKey: crypto.randomUUID().replace(/-/g, ""),
        });
    const consentText = await services.settings.get("consent.text");
    await services.messaging.recordConsent(actor, { patientId: patient.id, phone: input.phone, kind: "ESSENTIAL_MESSAGES", granted: true, textVersion: consentText.version, source: "website" });
    const appt = await services.appointments.confirmHold(actor, { holdToken: input.holdToken, patientId: patient.id });
    const doctor = await services.schedule.getDoctor(appt.doctorId);
    return { reference: appt.id.slice(0, 6).toUpperCase(), startAt: appt.startAt.toISOString(), doctor: doctor.name };
  },
);
