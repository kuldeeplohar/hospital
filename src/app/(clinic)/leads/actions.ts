"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { clinicAction } from "@/shared/action";
import { f } from "@/shared/validation/fields";

export const createLeadAction = clinicAction("lead.create", { permission: "lead.manage", schema: z.strictObject({ name: f.name(), phone: f.optionalMobile(), source: z.enum(["WALK_IN", "PHONE", "WHATSAPP", "WEBSITE", "CAMP", "REFERRAL", "OTHER"]), interest: f.optionalText(120), notes: f.optionalText(500), followUpDate: f.optionalIsoDate() }) }, async (input, ctx) => {
  await ctx.services.leads.create(ctx.actor, input);
  revalidatePath("/leads");
  return { ok: true };
});
export const updateLeadAction = clinicAction("lead.update", { permission: "lead.manage", schema: z.strictObject({ leadId: f.uuid(), version: z.number().int().min(0), status: z.enum(["NEW", "CONTACTED", "CONVERTED", "LOST"]) }) }, async (input, ctx) => {
  await ctx.services.leads.update(ctx.actor, input);
  revalidatePath("/leads");
  return { ok: true };
});
export const createPackageAction = clinicAction("package.create", { permission: "package.manage", schema: z.strictObject({ name: f.text(80), description: f.optionalText(300), price: f.rupees(), services: z.array(z.string().min(1).max(80)).max(30) }) }, async (input, ctx) => {
  await ctx.services.leads.createPackage(ctx.actor, input);
  revalidatePath("/leads");
  return { ok: true };
});
