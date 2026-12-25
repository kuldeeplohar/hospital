import { z } from "zod";
import { f } from "@/shared/validation/fields";

export const itemSchema = z.strictObject({
  itemId: f.optionalUuid(),
  version: z.number().int().min(0).optional(),
  code: z.preprocess((v) => (typeof v === "string" ? v.trim().toUpperCase() : v), z.string().regex(/^[A-Z0-9_-]{2,30}$/, "v.billing.code")),
  kind: z.enum(["MEDICINE", "GENERAL"]).default("MEDICINE"),
  name: f.text(120),
  genericName: f.optionalText(120),
  form: f.optionalText(40),
  strength: f.optionalText(40),
  unit: f.text(20).default("unit"),
  hsnCode: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^\d{4,8}$/, "v.billing.hsnSac").optional()),
  taxPercent: z.preprocess((v) => (typeof v === "string" ? Number(v || 0) : v), z.number().min(0).max(100)).default(0),
  rxOnly: z.boolean().default(false),
  reorderLevel: f.int(0, 1_000_000).default(0),
  active: z.boolean().default(true),
});
export type ItemInput = z.output<typeof itemSchema>;

export const supplierSchema = z.strictObject({ name: f.text(120), phone: f.optionalMobile(), gstin: f.gstin(), address: f.optionalText(300) });

const purchaseLine = z
  .strictObject({
    itemId: f.uuid(),
    batchNo: f.text(40),
    expiryDate: f.optionalIsoDate(),
    mfgDate: f.optionalIsoDate(),
    quantity: f.int(1, 1_000_000),
    cost: f.rupees(),
    mrp: f.rupees(),
    salePrice: f.rupees(),
  })
  .superRefine((l, ctx) => {
    if (l.expiryDate && l.mfgDate && l.expiryDate <= l.mfgDate) ctx.addIssue({ code: "custom", path: ["expiryDate"], message: "v.pharmacy.expiryBeforeMfg" });
    if (l.salePrice > l.mrp) ctx.addIssue({ code: "custom", path: ["salePrice"], message: "v.pharmacy.priceAboveMrp" });
  });

export const purchaseSchema = z.strictObject({
  supplierId: f.uuid(),
  invoiceNo: f.text(40),
  invoiceDate: f.isoDate(),
  lines: z.array(purchaseLine).min(1, "v.pharmacy.noLines").max(200),
  idempotencyKey: f.idempotencyKey(),
});
export type PurchaseInput = z.output<typeof purchaseSchema>;

export const saleSchema = z.strictObject({
  patientId: f.optionalUuid(),
  prescriptionId: f.optionalUuid(),
  encounterId: f.optionalUuid(),
  lines: z.array(z.strictObject({ itemId: f.uuid(), quantity: f.int(1, 10_000) })).min(1, "v.pharmacy.noLines").max(100),
  acknowledgedWarnings: f.acknowledgedWarnings(),
  idempotencyKey: f.idempotencyKey(),
});
export type SaleInput = z.output<typeof saleSchema>;

export const saleReturnSchema = z.strictObject({
  saleId: f.uuid(),
  lines: z.array(z.strictObject({ saleLineId: f.uuid(), quantity: f.int(1, 10_000) })).min(1).max(100),
  reason: f.reason(),
});

export const adjustmentSchema = z.strictObject({ batchId: f.uuid(), countedQuantity: f.int(0, 1_000_000), reason: f.reason() });
