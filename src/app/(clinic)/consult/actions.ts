"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { amendSchema, certificateSchema, saveDraftSchema, signSchema, templateSchema } from "@/modules/prescriptions/schemas/prescription.schemas";
import { clinicAction } from "@/shared/action";
import { f } from "@/shared/validation/fields";

export const saveRxDraftAction = clinicAction("rx.save", { permission: "prescription.write", schema: saveDraftSchema }, async (input, ctx) => {
  const rx = await ctx.services.prescriptions.saveDraft(ctx.actor, input);
  return { version: rx.version };
});

export const signRxAction = clinicAction("rx.sign", { permission: "prescription.sign", schema: signSchema }, async (input, ctx) => {
  const rx = await ctx.services.prescriptions.sign(ctx.actor, input);
  revalidatePath(`/consult/${rx.encounterId}`);
  return { id: rx.id };
});

export const amendRxAction = clinicAction("rx.amend", { permission: "prescription.amend", schema: amendSchema }, async (input, ctx) => {
  const rx = await ctx.services.prescriptions.amend(ctx.actor, input);
  revalidatePath(`/consult/${rx.encounterId}`);
  return { id: rx.id };
});

export const saveTemplateAction = clinicAction("rx.template", { permission: "template.manage", schema: templateSchema }, async (input, ctx) => {
  const t = await ctx.services.prescriptions.saveTemplate(ctx.actor, input);
  return { id: t.id };
});

export const issueCertificateAction = clinicAction("rx.certificate", { permission: "certificate.issue", schema: certificateSchema }, async (input, ctx) => {
  const c = await ctx.services.prescriptions.issueCertificate(ctx.actor, input as never);
  return { id: c.id, number: c.number };
});

export const finishConsultAction = clinicAction("rx.finish", { permission: "opd.queue.manage", schema: z.strictObject({ encounterId: f.uuid() }) }, async (input, ctx) => {
  const token = await ctx.services.opd.tokenForEncounter(input.encounterId);
  if (token && token.status === "IN_CONSULTATION") await ctx.services.opd.moveToken(ctx.actor, { tokenId: token.id, version: token.version, to: "DONE" });
  revalidatePath("/consult");
  return { ok: true };
});
