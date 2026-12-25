import { z } from "zod";
import { f } from "@/shared/validation/fields";

export const createInvoiceSchema = z.strictObject({
  patientId: f.uuid(),
  encounterId: f.optionalUuid(),
  idempotencyKey: f.idempotencyKey(),
});

export const addServiceLineSchema = z.strictObject({
  invoiceId: f.uuid(),
  serviceItemId: f.uuid(),
  quantity: f.int(1, 10_000),
});

export const removeChargeSchema = z.strictObject({ invoiceId: f.uuid(), chargeId: f.uuid(), reason: f.reason() });

export const discountSchema = z.strictObject({
  invoiceId: f.uuid(),
  version: z.number().int().min(0),
  discount: f.rupees(),
  reason: f.optionalText(300),
  buyerGstin: f.gstin(),
  acknowledgedWarnings: f.acknowledgedWarnings(),
});

export const finalizeSchema = z.strictObject({
  invoiceId: f.uuid(),
  version: z.number().int().min(0),
  acknowledgedWarnings: f.acknowledgedWarnings(),
});

const referenceRule = <T extends { mode: string; reference?: string }>(v: T, ctx: z.RefinementCtx) => {
  if ((v.mode === "UPI" || v.mode === "CARD") && !v.reference) ctx.addIssue({ code: "custom", path: ["reference"], message: "v.billing.referenceRequired" });
};

/** Block: amount 0 or less, UPI/card without reference. Overpayment is checked on the server against dues. */
export const paymentSchema = z
  .strictObject({
    patientId: f.uuid(),
    invoiceId: f.optionalUuid(),
    amount: f.rupees({ min: 1 }),
    mode: z.enum(["CASH", "UPI", "CARD", "BANK", "ADVANCE"]),
    reference: f.optionalText(60),
    asAdvance: z.boolean().default(false),
    counter: z.string().regex(/^[A-Z0-9_-]{1,20}$/).default("MAIN"),
    idempotencyKey: f.idempotencyKey(),
  })
  .superRefine(referenceRule);
export type PaymentInput = z.output<typeof paymentSchema>;

export const refundSchema = z
  .strictObject({
    patientId: f.uuid(),
    invoiceId: f.optionalUuid(),
    amount: f.rupees({ min: 1 }),
    mode: z.enum(["CASH", "UPI", "CARD", "BANK"]),
    reference: f.optionalText(60),
    reason: f.reason(),
    counter: z.string().regex(/^[A-Z0-9_-]{1,20}$/).default("MAIN"),
    idempotencyKey: f.idempotencyKey(),
  })
  .superRefine(referenceRule);
export type RefundInput = z.output<typeof refundSchema>;

export const creditNoteSchema = z.strictObject({ invoiceId: f.uuid(), amount: f.rupees({ min: 1 }), reason: f.reason() });

export const cashClosingSchema = z.strictObject({
  counter: z.string().regex(/^[A-Z0-9_-]{1,20}$/).default("MAIN"),
  businessDate: f.isoDate(),
  countedCash: f.rupees(),
  acknowledgedWarnings: f.acknowledgedWarnings(),
});

export const serviceItemSchema = z.strictObject({
  serviceItemId: f.optionalUuid(),
  version: z.number().int().min(0).optional(),
  code: z.preprocess((v) => (typeof v === "string" ? v.trim().toUpperCase() : v), z.string().regex(/^[A-Z0-9_-]{2,20}$/, "v.billing.code")),
  name: f.text(120),
  category: z.enum(["CONSULTATION", "PROCEDURE", "LAB", "RADIOLOGY", "PHARMACY", "OT", "BED", "NURSING", "OTHER"]),
  price: f.rupees(),
  hsnSac: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^\d{4,8}$/, "v.billing.hsnSac").optional()),
  taxRateId: f.optionalUuid(),
  taxExempt: z.boolean(),
  active: z.boolean(),
});

export const taxRateSchema = z.strictObject({
  name: f.text(60),
  ratePercent: z.preprocess((v) => (typeof v === "string" ? Number(v) : v), z.number({ error: "v.number" }).min(0, "v.min").max(100, "v.max")),
});
