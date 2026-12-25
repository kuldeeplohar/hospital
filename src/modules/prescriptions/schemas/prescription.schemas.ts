import { z } from "zod";
import { limits } from "@/shared/config/limits";
import { f } from "@/shared/validation/fields";

/** Block: medicine without name, dose, frequency or duration. */
export const rxItemSchema = z.strictObject({
  medicineName: f.text(120),
  dose: f.text(60),
  frequency: f.text(60),
  durationDays: f.int(1, limits.prescription.maxDurationDays),
  route: f.optionalText(40),
  instructions: f.optionalText(200),
});

export const labOrderSchema = z.strictObject({ testName: f.text(120), notes: f.optionalText(200) });

export const rxContentSchema = z.strictObject({
  complaints: f.notes(2000),
  findings: f.notes(2000),
  diagnosis: f.notes(1000),
  advice: f.notes(2000),
  clinicalNotes: f.notes(4000),
  followUpDate: z.preprocess((v) => (v === "" ? undefined : v), f.futureOrTodayDate().optional()),
  items: z.array(rxItemSchema).max(limits.prescription.maxItems).default([]),
  labOrders: z.array(labOrderSchema).max(30).default([]),
});

export const saveDraftSchema = rxContentSchema.extend({
  prescriptionId: f.uuid(),
  version: z.number().int().min(0),
});
export type SaveDraftInput = z.output<typeof saveDraftSchema>;

export const signSchema = z.strictObject({
  prescriptionId: f.uuid(),
  version: z.number().int().min(0),
  acknowledgedWarnings: f.acknowledgedWarnings(),
});

export const amendSchema = z.strictObject({ prescriptionId: f.uuid(), reason: f.reason() });

export const templateSchema = z.strictObject({
  templateId: f.optionalUuid(),
  name: f.text(80),
  items: z.array(rxItemSchema).min(1).max(limits.prescription.maxItems),
});

export const certificateSchema = z
  .strictObject({
    patientId: f.uuid(),
    encounterId: f.optionalUuid(),
    kind: z.enum(["FITNESS", "MEDICAL_LEAVE", "OTHER"]),
    body: f.notes(3000).refine((v) => !!v && v.length >= 5, "v.required"),
    fromDate: f.optionalIsoDate(),
    toDate: f.optionalIsoDate(),
  })
  .refine((v) => !v.fromDate || !v.toDate || v.toDate >= v.fromDate, { path: ["toDate"], message: "v.schedule.endBeforeStart" });
