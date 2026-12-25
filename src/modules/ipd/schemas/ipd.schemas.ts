import { z } from "zod";
import { f } from "@/shared/validation/fields";

export const wardSchema = z.strictObject({ name: f.text(60), type: z.enum(["GENERAL", "SEMI_PRIVATE", "PRIVATE", "ICU", "NICU", "EMERGENCY"]), dailyCharge: f.rupees() });
export const bedSchema = z.strictObject({ wardId: f.uuid(), code: z.preprocess((v) => (typeof v === "string" ? v.trim().toUpperCase() : v), z.string().regex(/^[A-Z0-9-]{1,20}$/, "v.billing.code")) });
export const bedStatusSchema = z.strictObject({ bedId: f.uuid(), version: z.number().int().min(0), status: z.enum(["AVAILABLE", "BLOCKED", "CLEANING"]) });
export const admitSchema = z.strictObject({ patientId: f.uuid(), bedId: f.uuid(), doctorId: f.optionalUuid(), reason: f.optionalText(300), advance: f.rupees().optional(), advanceMode: z.enum(["CASH", "UPI", "CARD", "BANK"]).default("CASH"), advanceReference: f.optionalText(60), idempotencyKey: f.idempotencyKey() });
export const transferSchema = z.strictObject({ admissionId: f.uuid(), toBedId: f.uuid() });
export const dischargeSchema = z.strictObject({ admissionId: f.uuid(), acknowledgedWarnings: f.acknowledgedWarnings() });
export const medOrderSchema = z.strictObject({
  admissionId: f.uuid(), medicineName: f.text(120), dose: f.text(60), route: f.text(30),
  times: z.array(f.timeHHMM()).min(1, "v.ipd.timesNeeded").max(12), instructions: f.optionalText(200),
});
export const marSchema = z.strictObject({
  orderId: f.uuid(), scheduledAt: z.iso.datetime({ offset: true }), givenAt: z.iso.datetime({ offset: true }).optional(),
  status: z.enum(["GIVEN", "MISSED", "REFUSED", "HELD"]), reason: f.optionalText(200), acknowledgedWarnings: f.acknowledgedWarnings(),
});
export const noteSchema = z.strictObject({ admissionId: f.uuid(), kind: z.enum(["NOTE", "HANDOVER"]), note: f.notes(4000).refine((v) => !!v && v.length >= 3, "v.required") });
export const summarySchema = z.strictObject({
  admissionId: f.uuid(), diagnosis: f.notes(2000), courseInHospital: f.notes(6000), procedures: f.notes(2000), conditionAtDischarge: f.notes(1000), medicationsAdvice: f.notes(4000), followUp: f.notes(1000),
});
