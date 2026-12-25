"use server";
import { revalidatePath } from "next/cache";
import { closeCaseSchema, erRegisterSchema, mlcAddendumSchema, mlcSchema, monitoringSchema, startTreatmentSchema, triageSchema } from "@/modules/emergency/schemas/emergency.schemas";
import { clinicAction } from "@/shared/action";

export const erRegisterAction = clinicAction("er.register", { permission: "emergency.triage", schema: erRegisterSchema }, async (input, ctx) => {
  const c = await ctx.services.emergency.register(ctx.actor, input);
  revalidatePath("/emergency");
  return { id: c.id, number: c.number };
});
export const triageAction = clinicAction("er.triage", { permission: "emergency.triage", schema: triageSchema }, async (input, ctx) => {
  await ctx.services.emergency.triage(ctx.actor, input);
  revalidatePath(`/emergency/${input.caseId}`);
  return { ok: true };
});
export const startTreatmentAction = clinicAction("er.treatment.start", { permission: "emergency.triage", schema: startTreatmentSchema }, async (input, ctx) => {
  await ctx.services.emergency.startTreatment(ctx.actor, input);
  revalidatePath(`/emergency/${input.caseId}`);
  return { ok: true };
});
export const closeCaseAction = clinicAction("er.close", { permission: "emergency.triage", schema: closeCaseSchema }, async (input, ctx) => {
  const c = await ctx.services.emergency.close(ctx.actor, input);
  revalidatePath("/emergency");
  return { admissionId: c.admissionId };
});
export const mlcAction = clinicAction("er.mlc.file", { permission: "emergency.mlc", schema: mlcSchema }, async (input, ctx) => {
  const m = await ctx.services.emergency.fileMlc(ctx.actor, input);
  revalidatePath(`/emergency/${input.caseId}`);
  return m;
});
export const mlcAddendumAction = clinicAction("er.mlc.addendum", { permission: "emergency.mlc", schema: mlcAddendumSchema }, async (input, ctx) => {
  await ctx.services.emergency.addMlcAddendum(ctx.actor, input);
  revalidatePath(`/emergency/${input.caseId}`);
  return { ok: true };
});
export const monitoringAction = clinicAction("icu.chart", { permission: "icu.chart", schema: monitoringSchema }, async (input, ctx) => {
  const row = await ctx.services.emergency.recordMonitoring(ctx.actor, input);
  return { id: row.id };
});
