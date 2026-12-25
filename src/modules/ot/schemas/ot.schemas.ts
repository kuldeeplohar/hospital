import { z } from "zod";
import { f } from "@/shared/validation/fields";

/** Required multi-line text (keeps line breaks), at least 3 characters. */
const longText = (max: number) => f.notes(max).refine((v) => !!v && v.length >= 3, "v.required").transform((v) => v ?? "");
import { CHECKLIST_PHASES } from "../domain/types";

const version = () => z.number().int().min(0);
export const otRoomSchema = z.strictObject({ name: f.text(40) });
export const surgerySchema = z.strictObject({
  patientId: f.uuid(), roomId: f.uuid(), surgeonId: f.uuid(), anaesthetistId: f.optionalUuid(), procedure: f.text(200), anaesthesiaType: f.optionalText(40),
  emergency: z.boolean().default(false), start: z.iso.datetime({ offset: true, error: "v.date.invalid" }), durationMinutes: f.int(15, 24 * 60),
  charge: f.rupees().optional(), idempotencyKey: f.idempotencyKey(),
});
export const cancelSurgerySchema = z.strictObject({ surgeryId: f.uuid(), version: version(), reason: f.reason() });
export const consentSchema = z.strictObject({ surgeryId: f.uuid(), version: version(), consentBy: f.name(), relation: f.text(40), witness: f.optionalText(100) });
export const checklistSchema = z.strictObject({ surgeryId: f.uuid(), version: version(), phase: z.enum(CHECKLIST_PHASES as [string, ...string[]]), items: z.record(z.string().max(40), z.boolean()) });
export const startSurgerySchema = z.strictObject({ surgeryId: f.uuid(), version: version(), overrideReason: f.optionalText(500), acknowledgedWarnings: f.acknowledgedWarnings() });
export const consumableSchema = z.strictObject({ surgeryId: f.uuid(), itemName: f.text(120), quantity: f.int(1, 10_000), unitPrice: f.rupees({ min: 0 }) });
export const opNoteSchema = z.strictObject({ surgeryId: f.uuid(), version: version(), note: longText(10_000) });
export const surgeryVersionSchema = z.strictObject({ surgeryId: f.uuid(), version: version() });
