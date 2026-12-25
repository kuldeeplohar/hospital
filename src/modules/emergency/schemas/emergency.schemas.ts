import { z } from "zod";
import { f } from "@/shared/validation/fields";

/** Required multi-line text (keeps line breaks), at least 3 characters. */
const longText = (max: number) => f.notes(max).refine((v) => !!v && v.length >= 3, "v.required").transform((v) => v ?? "");
import { ER_OUTCOMES, TRIAGE_LEVELS } from "../domain/types";

const iso = () => z.iso.datetime({ offset: true, error: "v.date.invalid" });

/** Quick ER registration: a known patient, or an unknown one with no required details at all. */
export const erRegisterSchema = z.strictObject({
  patientId: f.optionalUuid(),
  gender: f.gender().default("NOT_STATED"),
  approxAgeYears: f.optionalInt(0, 120),
  description: f.optionalText(300),
  complaint: f.optionalText(300),
  broughtBy: f.optionalText(120),
  idempotencyKey: f.idempotencyKey(),
});
export const triageSchema = z.strictObject({ caseId: f.uuid(), version: z.number().int().min(0), level: z.enum(TRIAGE_LEVELS) });
export const startTreatmentSchema = z.strictObject({ caseId: f.uuid(), version: z.number().int().min(0) });
export const closeCaseSchema = z.strictObject({
  caseId: f.uuid(), version: z.number().int().min(0), outcome: z.enum(ER_OUTCOMES), note: f.optionalText(500), bedId: f.optionalUuid(),
  idempotencyKey: f.idempotencyKey(),
}).refine((v) => v.outcome !== "ADMITTED" || !!v.bedId, { path: ["bedId"], message: "v.er.bedNeeded" });
export const mlcSchema = z.strictObject({
  caseId: f.uuid(), policeStation: f.optionalText(120), informedTo: f.optionalText(120), informedAt: iso().optional(), broughtBy: f.optionalText(120),
  incident: longText(4000), injuries: longText(4000),
});
export const mlcAddendumSchema = z.strictObject({ caseId: f.uuid(), note: longText(2000) });
export const monitoringSchema = z.strictObject({
  encounterId: f.uuid(),
  recordedAt: iso().optional(),
  pulse: f.optionalInt(-1000, 1000), systolic: f.optionalInt(-1000, 1000), diastolic: f.optionalInt(-1000, 1000), spo2: f.optionalInt(-1000, 1000),
  respRate: f.optionalInt(-1000, 1000), temperatureC: f.optionalDecimal(-1000, 1000), gcs: f.optionalInt(-100, 100), fio2: f.optionalInt(-1000, 1000),
  ventMode: f.optionalText(30), intakeMl: f.optionalInt(-100000, 100000), outputMl: f.optionalInt(-100000, 100000), note: f.optionalText(500),
  acknowledgedWarnings: f.acknowledgedWarnings(),
});
export type MonitoringFormInput = z.output<typeof monitoringSchema>;
