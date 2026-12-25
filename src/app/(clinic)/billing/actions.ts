"use server";
import { revalidatePath } from "next/cache";
import {
  addServiceLineSchema, cashClosingSchema, createInvoiceSchema, creditNoteSchema, discountSchema, finalizeSchema, paymentSchema, refundSchema,
  removeChargeSchema, serviceItemSchema, taxRateSchema,
} from "@/modules/billing/schemas/billing.schemas";
import { clinicAction } from "@/shared/action";

export const createInvoiceAction = clinicAction("invoice.create", { permission: "invoice.create", schema: createInvoiceSchema }, async (input, ctx) => {
  const inv = await ctx.services.billing.createDraft(ctx.actor, input);
  return { id: inv.id };
});

export const addServiceLineAction = clinicAction("invoice.line", { permission: "invoice.create", schema: addServiceLineSchema }, async (input, ctx) => {
  const inv = await ctx.services.billing.addServiceLine(ctx.actor, input);
  revalidatePath(`/billing/${inv.id}`);
  return { version: inv.version };
});

export const removeChargeAction = clinicAction("invoice.line.remove", { permission: "invoice.create", schema: removeChargeSchema }, async (input, ctx) => {
  const inv = await ctx.services.billing.removeCharge(ctx.actor, input);
  revalidatePath(`/billing/${inv.id}`);
  return { version: inv.version };
});

export const discountAction = clinicAction("invoice.discount", { permission: "invoice.create", schema: discountSchema }, async (input, ctx) => {
  const inv = await ctx.services.billing.setDiscount(ctx.actor, input);
  revalidatePath(`/billing/${inv.id}`);
  return { version: inv.version };
});

export const finalizeAction = clinicAction("invoice.finalize", { permission: "invoice.finalize", schema: finalizeSchema }, async (input, ctx) => {
  const inv = await ctx.services.billing.finalize(ctx.actor, input);
  revalidatePath(`/billing/${inv.id}`);
  return { number: inv.number };
});

export const collectPaymentAction = clinicAction("payment.collect", { permission: "payment.collect", schema: paymentSchema }, async (input, ctx) => {
  const p = await ctx.services.billing.collect(ctx.actor, input);
  if (input.invoiceId) revalidatePath(`/billing/${input.invoiceId}`);
  return { id: p.id, receiptNumber: p.receiptNumber };
});

export const refundAction = clinicAction("invoice.refund", { permission: "invoice.refund", schema: refundSchema }, async (input, ctx) => {
  const r = await ctx.services.billing.refund(ctx.actor, input);
  if (input.invoiceId) revalidatePath(`/billing/${input.invoiceId}`);
  return { number: r.number };
});

export const creditNoteAction = clinicAction("invoice.credit", { permission: "invoice.credit", schema: creditNoteSchema }, async (input, ctx) => {
  const c = await ctx.services.billing.creditNote(ctx.actor, input);
  revalidatePath(`/billing/${input.invoiceId}`);
  return { number: c.number };
});

export const closeCashAction = clinicAction("cash.close", { permission: "cash.close", schema: cashClosingSchema }, async (input, ctx) => {
  const r = await ctx.services.billing.closeCash(ctx.actor, input);
  revalidatePath("/billing/cash-closing");
  return r;
});

export const saveServiceItemAction = clinicAction("service.save", { permission: "service.manage", schema: serviceItemSchema }, async (input, ctx) => {
  const s = await ctx.services.billing.saveServiceItem(ctx.actor, input);
  revalidatePath("/settings/billing");
  return { id: s.id };
});

export const createTaxRateAction = clinicAction("tax.create", { permission: "tax.manage", schema: taxRateSchema }, async (input, ctx) => {
  const t = await ctx.services.billing.createTaxRate(ctx.actor, input);
  revalidatePath("/settings/billing");
  return { id: t.id };
});
