import { z } from "zod";
import { f } from "@/shared/validation/fields";
import { AMBULANCE_KINDS, BLOOD_COMPONENTS, BLOOD_GROUPS, DIET_TYPES } from "../domain/types";

const version = () => z.number().int().min(0);
const code = (max: number) => z.preprocess((v) => (typeof v === "string" ? v.trim().toUpperCase() : v), z.string({ error: "v.required" }).regex(new RegExp(`^[A-Z0-9/-]{1,${max}}$`), "v.billing.code"));

export const bloodUnitSchema = z.strictObject({
  unitNumber: code(30), bloodGroup: z.enum(BLOOD_GROUPS), component: z.enum(BLOOD_COMPONENTS), volumeMl: f.optionalInt(1, 1000), source: f.optionalText(120),
  collectedOn: f.isoDate(), expiresOn: f.isoDate(),
});
export const issueBloodSchema = z.strictObject({ unitId: f.uuid(), version: version(), patientId: f.uuid(), crossmatch: z.enum(["COMPATIBLE", "INCOMPATIBLE"]), charge: f.rupees().optional(), acknowledgedWarnings: f.acknowledgedWarnings() });
export const discardBloodSchema = z.strictObject({ unitId: f.uuid(), version: version(), reason: f.reason() });
export const ambulanceSchema = z.strictObject({ regNumber: code(15), kind: z.enum(AMBULANCE_KINDS) });
export const dispatchSchema = z.strictObject({
  ambulanceId: f.uuid(), patientId: f.optionalUuid(), callerName: f.optionalText(100), callerPhone: f.optionalMobile(), pickup: f.text(200), dropAt: f.text(200),
  driverName: f.optionalText(100), idempotencyKey: f.idempotencyKey(),
});
export const completeTripSchema = z.strictObject({ tripId: f.uuid(), version: version(), distanceKm: f.optionalDecimal(0, 2000), charge: f.rupees().optional() });
export const cancelTripSchema = z.strictObject({ tripId: f.uuid(), version: version(), reason: f.reason() });
export const dietSchema = z.strictObject({ admissionId: f.uuid(), dietType: z.enum(DIET_TYPES), notes: f.optionalText(300) });
export const equipmentSchema = z.strictObject({ assetTag: code(30), name: f.text(120), location: f.optionalText(120), serviceIntervalDays: f.int(1, 3650), lastServiceOn: f.optionalIsoDate() });
export const serviceSchema = z.strictObject({ equipmentId: f.uuid(), servicedOn: f.isoDate(), vendor: f.optionalText(120), notes: f.optionalText(500), cost: f.rupees().default(0) });
export const outOfOrderSchema = z.strictObject({ equipmentId: f.uuid(), version: version(), outOfOrder: z.boolean(), reason: f.reason() });
