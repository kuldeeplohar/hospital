import { z } from "zod";
import { f } from "@/shared/validation/fields";

export const walkInTokenSchema = z.strictObject({
  patientId: f.uuid(),
  doctorId: f.uuid(),
  priority: z.enum(["NORMAL", "EMERGENCY"]).default("NORMAL"),
  idempotencyKey: f.idempotencyKey(),
});

export const checkInSchema = z.strictObject({ appointmentId: f.uuid(), version: z.number().int().min(0) });

export const tokenActionSchema = z.strictObject({
  tokenId: f.uuid(),
  version: z.number().int().min(0),
  to: z.enum(["CALLED", "IN_CONSULTATION", "DONE", "SKIPPED", "WAITING", "CANCELLED"]),
  reason: f.optionalText(200),
});

export const vitalsSchema = z.strictObject({
  patientId: f.uuid(),
  encounterId: f.optionalUuid(),
  heightCm: f.optionalDecimal(-1000, 1000),
  weightKg: f.optionalDecimal(-1000, 1000),
  temperatureC: f.optionalDecimal(-1000, 1000),
  pulse: f.optionalInt(-1000, 1000),
  respRate: f.optionalInt(-1000, 1000),
  systolic: f.optionalInt(-1000, 1000),
  diastolic: f.optionalInt(-1000, 1000),
  spo2: f.optionalInt(-1000, 1000),
  bloodSugar: f.optionalInt(-10000, 10000),
  painScore: f.optionalInt(-100, 100),
  recordedAt: z.iso.datetime({ offset: true }).optional(),
  acknowledgedWarnings: f.acknowledgedWarnings(),
});
export type VitalsFormInput = z.output<typeof vitalsSchema>;
