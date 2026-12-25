import { z } from "zod";
import { f } from "@/shared/validation/fields";

const num = z.preprocess((v) => (v === "" || v === null || v === undefined ? null : typeof v === "string" ? Number(v) : v), z.number({ error: "v.number" }).finite().nullable());

export const labTestSchema = z
  .strictObject({
    testId: f.optionalUuid(),
    version: z.number().int().min(0).optional(),
    code: z.preprocess((v) => (typeof v === "string" ? v.trim().toUpperCase() : v), z.string().regex(/^[A-Z0-9_-]{2,20}$/, "v.billing.code")),
    name: f.text(120),
    sampleType: f.text(40),
    valueType: z.enum(["NUMBER", "TEXT", "OPTION"]),
    unit: f.optionalText(20),
    options: z.array(z.string().min(1).max(40)).max(20).default([]),
    price: f.rupees(),
    active: z.boolean().default(true),
  })
  .refine((v) => v.valueType !== "OPTION" || v.options.length >= 2, { path: ["options"], message: "v.lab.optionsNeeded" });

export const rangeSchema = z
  .strictObject({
    testId: f.uuid(),
    gender: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["MALE", "FEMALE", "OTHER"]).optional()),
    minAgeYears: f.int(0, 120).default(0),
    maxAgeYears: f.int(0, 120).default(120),
    low: num, high: num, criticalLow: num, criticalHigh: num,
  })
  .superRefine((r, ctx) => {
    if (r.maxAgeYears < r.minAgeYears) ctx.addIssue({ code: "custom", path: ["maxAgeYears"], message: "v.range.order" });
    if (r.low !== null && r.high !== null && r.low >= r.high) ctx.addIssue({ code: "custom", path: ["high"], message: "v.range.order" });
    if (r.criticalLow !== null && r.low !== null && r.criticalLow > r.low) ctx.addIssue({ code: "custom", path: ["criticalLow"], message: "v.lab.criticalOutside" });
    if (r.criticalHigh !== null && r.high !== null && r.criticalHigh < r.high) ctx.addIssue({ code: "custom", path: ["criticalHigh"], message: "v.lab.criticalOutside" });
  });

export const orderSchema = z.strictObject({
  patientId: f.uuid(),
  encounterId: f.optionalUuid(),
  prescriptionId: f.optionalUuid(),
  testIds: z.array(f.uuid()).min(1, "v.lab.noTests").max(50),
  idempotencyKey: f.idempotencyKey(),
});

export const collectSchema = z.strictObject({ orderId: f.uuid(), orderTestIds: z.array(f.uuid()).min(1).max(50), sampleType: f.text(40) });

export const resultSchema = z.strictObject({
  orderTestId: f.uuid(),
  value: z.preprocess((v) => (typeof v === "number" ? String(v) : v), z.string().trim().min(1, "v.required").max(500)),
  acknowledgedWarnings: f.acknowledgedWarnings(),
});

export const approveSchema = z.strictObject({ orderId: f.uuid(), version: z.number().int().min(0) });
export const ackCriticalSchema = z.strictObject({ orderTestId: f.uuid() });
export const deliverSchema = z.strictObject({ orderId: f.uuid(), kind: z.enum(["LAB", "RADIOLOGY"]) });

export const radiologyOrderSchema = z.strictObject({
  patientId: f.uuid(), encounterId: f.optionalUuid(), modality: z.enum(["XRAY", "USG", "CT", "MRI", "ECG", "ECHO", "OTHER"]), studyName: f.text(120), price: f.rupees(),
});
export const radiologyReportSchema = z.strictObject({ orderId: f.uuid(), version: z.number().int().min(0), reportText: f.notes(8000).refine((v) => !!v && v.length >= 5, "v.required") });
