"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { admitSchema, bedSchema, bedStatusSchema, dischargeSchema, marSchema, medOrderSchema, noteSchema, summarySchema, transferSchema, wardSchema } from "@/modules/ipd/schemas/ipd.schemas";
import { clinicAction } from "@/shared/action";
import { f } from "@/shared/validation/fields";

export const wardAction = clinicAction("ward.create", { permission: "bed.manage", schema: wardSchema }, async (input, ctx) => { await ctx.services.ipd.createWard(ctx.actor, input); revalidatePath("/ipd"); return { ok: true }; });
export const bedAction = clinicAction("bed.create", { permission: "bed.manage", schema: bedSchema }, async (input, ctx) => { await ctx.services.ipd.addBed(ctx.actor, input); revalidatePath("/ipd"); return { ok: true }; });
export const bedStatusAction = clinicAction("bed.status", { permission: "bed.manage", schema: bedStatusSchema }, async (input, ctx) => { await ctx.services.ipd.setBedStatus(ctx.actor, input); revalidatePath("/ipd"); return { ok: true }; });
export const admitAction = clinicAction("ipd.admit", { permission: "ipd.admit", schema: admitSchema }, async (input, ctx) => { const r = await ctx.services.ipd.admit(ctx.actor, input); revalidatePath("/ipd"); return r; });
export const transferAction = clinicAction("ipd.transfer", { permission: "ipd.transfer", schema: transferSchema }, async (input, ctx) => { await ctx.services.ipd.transfer(ctx.actor, input); revalidatePath(`/ipd/${input.admissionId}`); return { ok: true }; });
export const dischargeAction = clinicAction("ipd.discharge", { permission: "ipd.discharge", schema: dischargeSchema }, async (input, ctx) => { const r = await ctx.services.ipd.discharge(ctx.actor, input); revalidatePath(`/ipd/${input.admissionId}`); return r; });
export const medOrderAction = clinicAction("ipd.med.order", { permission: "prescription.write", schema: medOrderSchema }, async (input, ctx) => { await ctx.services.ipd.orderMedication(ctx.actor, input); revalidatePath(`/ipd/${input.admissionId}`); return { ok: true }; });
export const stopMedAction = clinicAction("ipd.med.stop", { permission: "prescription.write", schema: z.strictObject({ orderId: f.uuid(), admissionId: f.uuid() }) }, async (input, ctx) => { await ctx.services.ipd.stopMedication(ctx.actor, input.orderId); revalidatePath(`/ipd/${input.admissionId}`); return { ok: true }; });
export const marAction = clinicAction("ipd.mar", { permission: "nursing.mar", schema: marSchema }, async (input, ctx) => {
  await ctx.services.ipd.recordDose(ctx.actor, { ...input, scheduledAt: new Date(input.scheduledAt), givenAt: input.givenAt ? new Date(input.givenAt) : undefined });
  revalidatePath("/ipd");
  return { ok: true };
});
export const noteAction = clinicAction("ipd.note", { permission: ["nursing.chart", "nursing.handover"], schema: noteSchema }, async (input, ctx) => { await ctx.services.ipd.addNote(ctx.actor, input as never); revalidatePath(`/ipd/${input.admissionId}`); return { ok: true }; });
export const summaryAction = clinicAction("ipd.summary", { permission: "ipd.discharge", schema: summarySchema }, async (input, ctx) => { const s = await ctx.services.ipd.saveSummary(ctx.actor, input); revalidatePath(`/ipd/${input.admissionId}`); return { version: s.version }; });
export const signSummaryAction = clinicAction("ipd.summary.sign", { permission: "prescription.sign", schema: z.strictObject({ admissionId: f.uuid(), version: z.number().int().min(0) }) }, async (input, ctx) => { await ctx.services.ipd.signSummary(ctx.actor, input.admissionId, input.version); revalidatePath(`/ipd/${input.admissionId}`); return { ok: true }; });
