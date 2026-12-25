import { z } from "zod";
import { limits } from "@/shared/config/limits";
import { f } from "@/shared/validation/fields";
import { BLOOD_GROUPS } from "../domain/types";

const allergyInput = z.strictObject({
  allergen: f.text(100),
  reaction: f.optionalText(200),
  severity: z.enum(["MILD", "MODERATE", "SEVERE", "UNKNOWN"]).default("UNKNOWN"),
});

const patientFields = {
  name: f.name(),
  gender: f.gender(),
  dob: f.dob(),
  ageYears: f.optionalInt(0, limits.ageYears.max),
  phone: f.optionalMobile(),
  phoneMissingReason: f.optionalText(200),
  email: f.optionalEmail(),
  address: f.optionalText(limits.address.max),
  city: f.optionalText(80),
  pincode: f.pincode(),
  bloodGroup: z.preprocess((v) => (v === "" ? undefined : v), z.enum(BLOOD_GROUPS).optional()),
  abhaNumber: f.abha(),
  guardianName: f.optionalText(100),
  guardianRelation: f.optionalText(40),
  notes: f.notes(1000),
};

/** Block: missing name; no phone and no reason; DOB in the future. */
function blockRules<T extends { phone?: string; phoneMissingReason?: string; dob?: string; ageYears?: number }>(v: T, ctx: z.RefinementCtx) {
  if (!v.phone && !v.phoneMissingReason) {
    ctx.addIssue({ code: "custom", path: ["phone"], message: "v.patient.phoneOrReason" });
  }
  if (v.dob && v.ageYears !== undefined) {
    ctx.addIssue({ code: "custom", path: ["ageYears"], message: "v.patient.dobOrAge" });
  }
}

const registerFields = {
  ...patientFields,
  familyOfPatientId: f.optionalUuid(),
  familyRelation: f.optionalText(40),
  allergies: z.array(allergyInput).max(30).default([]),
};

/** Browser-side form check (same rules, without server-only fields). */
export const patientCreateFormSchema = z.strictObject(registerFields).superRefine(blockRules);
export const patientEditFormSchema = z.strictObject(patientFields).superRefine(blockRules);

export const registerPatientSchema = z
  .strictObject({ ...registerFields, acknowledgedWarnings: f.acknowledgedWarnings(), idempotencyKey: f.idempotencyKey() })
  .superRefine(blockRules);
export type RegisterPatientInput = z.output<typeof registerPatientSchema>;

export const updatePatientSchema = z
  .strictObject({
    patientId: f.uuid(),
    version: z.number().int().min(0),
    ...patientFields,
    acknowledgedWarnings: f.acknowledgedWarnings(),
    reason: f.optionalText(300),
  })
  .superRefine(blockRules);
export type UpdatePatientInput = z.output<typeof updatePatientSchema>;

export const addAllergySchema = z.strictObject({ patientId: f.uuid(), ...allergyInput.shape });
export const removeAllergySchema = z.strictObject({ patientId: f.uuid(), allergyId: f.uuid(), reason: f.reason() });

export const mergePatientsSchema = z
  .strictObject({ sourceId: f.uuid(), targetId: f.uuid(), reason: f.reason() })
  .refine((v) => v.sourceId !== v.targetId, { path: ["targetId"], message: "v.patient.mergeSame" });

export const searchPatientsSchema = z.strictObject({
  q: z.preprocess((v) => (typeof v === "string" ? v.trim().slice(0, 100) : v), z.string().optional()),
  cursor: f.cursor(),
  limit: f.pageSize(),
});

/** Emergency: quick registration as an unknown patient; details completed later. */
export const quickUnknownPatientSchema = z.strictObject({
  gender: f.gender().default("NOT_STATED"),
  approxAgeYears: f.optionalInt(0, limits.ageYears.max),
  description: f.optionalText(200),
  idempotencyKey: f.idempotencyKey(),
});
