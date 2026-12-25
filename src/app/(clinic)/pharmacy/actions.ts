"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adjustmentSchema, itemSchema, purchaseSchema, saleReturnSchema, saleSchema, supplierSchema } from "@/modules/pharmacy/schemas/pharmacy.schemas";
import { clinicAction } from "@/shared/action";
import { f } from "@/shared/validation/fields";

export const saveItemAction = clinicAction("item.save", { permission: ["pharmacy.stock.adjust", "store.manage"], schema: itemSchema }, async (input, ctx) => {
  const it = await ctx.services.pharmacy.saveItem(ctx.actor, input);
  revalidatePath("/pharmacy");
  return { id: it.id };
});

export const createSupplierAction = clinicAction("supplier.create", { permission: "supplier.manage", schema: supplierSchema }, async (input, ctx) => {
  const s = await ctx.services.pharmacy.createSupplier(ctx.actor, input);
  revalidatePath("/pharmacy");
  return s;
});

export const purchaseAction = clinicAction("pharmacy.purchase", { permission: "pharmacy.purchase", schema: purchaseSchema }, async (input, ctx) => {
  const p = await ctx.services.pharmacy.purchase(ctx.actor, input);
  revalidatePath("/pharmacy");
  return p;
});

export const sellAction = clinicAction("pharmacy.sell", { permission: "pharmacy.sell", schema: saleSchema }, async (input, ctx) => {
  const s = await ctx.services.pharmacy.sell(ctx.actor, input);
  revalidatePath("/pharmacy");
  return s;
});

export const returnAction = clinicAction("pharmacy.return", { permission: "pharmacy.return", schema: saleReturnSchema }, async (input, ctx) => {
  const r = await ctx.services.pharmacy.returnSale(ctx.actor, input);
  revalidatePath("/pharmacy");
  return r;
});

export const adjustAction = clinicAction("stock.adjust", { permission: "pharmacy.stock.adjust", schema: adjustmentSchema }, async (input, ctx) => {
  const r = await ctx.services.pharmacy.adjust(ctx.actor, input);
  revalidatePath("/pharmacy");
  return r;
});

export const searchItemsAction = clinicAction("item.search", { permission: "pharmacy.view", schema: z.strictObject({ q: z.string().max(60) }), write: false }, async (input, ctx) => {
  return (await ctx.services.pharmacy.stock({ q: input.q })).slice(0, 15).map((s) => ({ id: s.id, name: s.name, strength: s.strength, rxOnly: s.rxOnly, stock: s.totalQuantity }));
});

export const patientRxAction = clinicAction("pharmacy.rx", { permission: "pharmacy.view", schema: z.strictObject({ patientId: f.uuid() }), write: false }, async (input, ctx) => {
  const rx = await ctx.services.pharmacy.prescriptionFor(input.patientId);
  const allergies = await ctx.services.patients.activeAllergies(input.patientId);
  return { prescription: rx ? { id: rx.id, items: rx.items.map((i) => ({ medicineName: i.medicineName, dose: i.dose, frequency: i.frequency, durationDays: i.durationDays })) } : null, allergies: allergies.map((a) => a.allergen) };
});

export const batchesAction = clinicAction("pharmacy.batches", { permission: "pharmacy.view", schema: z.strictObject({ itemId: f.uuid() }), write: false }, async (input, ctx) => {
  return (await ctx.services.pharmacy.batches(input.itemId, ctx.actor.branchId)).map((b) => ({ ...b, createdAt: b.createdAt.toISOString() }));
});
