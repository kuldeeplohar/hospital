import { z } from "zod";
import { f } from "@/shared/validation/fields";

const source = z.enum(["WHATSAPP", "WEBSITE", "PHONE", "WALK_IN", "RECEPTION"]);

export const bookSchema = z.strictObject({
  patientId: f.uuid(),
  doctorId: f.uuid(),
  startAt: z.iso.datetime({ offset: true, error: "v.date.invalid" }).transform((s) => new Date(s)),
  source: source.default("RECEPTION"),
  reason: f.optionalText(200),
  acknowledgedWarnings: f.acknowledgedWarnings(),
  idempotencyKey: f.idempotencyKey(),
});
export type BookInput = z.output<typeof bookSchema>;

export const holdSchema = z.strictObject({
  doctorId: f.uuid(),
  startAt: z.iso.datetime({ offset: true, error: "v.date.invalid" }).transform((s) => new Date(s)),
  source,
});

export const rescheduleSchema = z.strictObject({
  appointmentId: f.uuid(),
  version: z.number().int().min(0),
  startAt: z.iso.datetime({ offset: true, error: "v.date.invalid" }).transform((s) => new Date(s)),
  doctorId: f.optionalUuid(),
  reason: f.reason(),
  acknowledgedWarnings: f.acknowledgedWarnings(),
});
export type RescheduleInput = z.output<typeof rescheduleSchema>;

export const statusChangeSchema = z.strictObject({
  appointmentId: f.uuid(),
  version: z.number().int().min(0),
  to: z.enum(["CONFIRMED", "CANCELLED", "NO_SHOW"]),
  reason: f.optionalText(300),
});

export const dayListSchema = z.strictObject({
  date: f.isoDate(),
  doctorId: f.optionalUuid(),
  status: z.string().max(20).optional(),
});
