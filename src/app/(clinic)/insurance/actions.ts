"use server";
import { revalidatePath } from "next/cache";
import type { ClaimDocumentKind } from "@/modules/insurance/domain/types";
import {
  cancelClaimSchema, claimAnswerSchema, claimDecisionSchema, claimDocumentSchema, claimQuerySchema, claimSchema, claimVersionSchema, insurerSchema, policySchema,
  preAuthDecisionSchema, preAuthSchema, settleSchema,
} from "@/modules/insurance/schemas/insurance.schemas";
import { clinicAction } from "@/shared/action";

const claimDone = (id: string) => {
  revalidatePath(`/insurance/claims/${id}`);
  return { ok: true };
};

export const insurerAction = clinicAction("insurance.insurer.create", { permission: "insurance.manage", schema: insurerSchema }, async (input, ctx) => {
  await ctx.services.insurance.createInsurer(ctx.actor, { ...input, requiredDocs: input.requiredDocs as ClaimDocumentKind[] });
  revalidatePath("/insurance");
  return { ok: true };
});
export const policyAction = clinicAction("insurance.policy.create", { permission: "insurance.manage", schema: policySchema }, async (input, ctx) => {
  const { sumInsured, ...rest } = input;
  await ctx.services.insurance.addPolicy(ctx.actor, { ...rest, tpaId: rest.tpaId ?? null, memberId: rest.memberId ?? null, sumInsuredPaise: sumInsured ?? null });
  revalidatePath("/insurance");
  return { ok: true };
});
export const preAuthAction = clinicAction("insurance.preauth.request", { permission: "claim.manage", schema: preAuthSchema }, async (input, ctx) => {
  const pa = await ctx.services.insurance.requestPreAuth(ctx.actor, input);
  revalidatePath("/ipd");
  return { id: pa.id, number: pa.number };
});
export const preAuthDecisionAction = clinicAction("insurance.preauth.decide", { permission: "claim.manage", schema: preAuthDecisionSchema }, async (input, ctx) => {
  await ctx.services.insurance.decidePreAuth(ctx.actor, input);
  revalidatePath("/ipd");
  return { ok: true };
});
export const claimAction = clinicAction("insurance.claim.create", { permission: "claim.manage", schema: claimSchema }, async (input, ctx) => {
  const c = await ctx.services.insurance.createClaim(ctx.actor, input);
  revalidatePath(`/billing/${input.invoiceId}`);
  return { id: c.id, number: c.number };
});
export const claimDocumentAction = clinicAction("insurance.claim.document", { permission: "claim.manage", schema: claimDocumentSchema }, async (input, ctx) => {
  await ctx.services.insurance.attachDocument(ctx.actor, input);
  return claimDone(input.claimId);
});
export const submitClaimAction = clinicAction("insurance.claim.submit", { permission: "claim.manage", schema: claimVersionSchema }, async (input, ctx) => {
  await ctx.services.insurance.submit(ctx.actor, input);
  return claimDone(input.claimId);
});
export const claimQueryAction = clinicAction("insurance.claim.query", { permission: "claim.manage", schema: claimQuerySchema }, async (input, ctx) => {
  await ctx.services.insurance.raiseQuery(ctx.actor, input);
  return claimDone(input.claimId);
});
export const claimAnswerAction = clinicAction("insurance.claim.query.answer", { permission: "claim.manage", schema: claimAnswerSchema }, async (input, ctx) => {
  await ctx.services.insurance.answerQuery(ctx.actor, input);
  return claimDone(input.claimId);
});
export const claimDecisionAction = clinicAction("insurance.claim.decide", { permission: "claim.manage", schema: claimDecisionSchema }, async (input, ctx) => {
  await ctx.services.insurance.decide(ctx.actor, input);
  return claimDone(input.claimId);
});
export const settleClaimAction = clinicAction("insurance.claim.settle", { permission: "claim.manage", schema: settleSchema }, async (input, ctx) => {
  await ctx.services.insurance.settle(ctx.actor, input);
  return claimDone(input.claimId);
});
export const cancelClaimAction = clinicAction("insurance.claim.cancel", { permission: "claim.manage", schema: cancelClaimSchema }, async (input, ctx) => {
  await ctx.services.insurance.cancelClaim(ctx.actor, input);
  return claimDone(input.claimId);
});
