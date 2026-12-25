"use server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { clinicAction } from "@/shared/action";
import { BRANCH_COOKIE } from "@/shared/auth/context";
import { BranchService } from "@/modules/core/services/branch.service";
import { NotFoundError } from "@/shared/errors";
import { f } from "@/shared/validation/fields";

const code = z.preprocess((v) => (typeof v === "string" ? v.trim().toUpperCase() : v), z.string({ error: "v.required" }).regex(/^[A-Z0-9-]{2,12}$/, "v.billing.code"));

export const createBranchAction = clinicAction("branch.create", { permission: "branch.manage", schema: z.strictObject({ code, name: f.text(120), address: f.optionalText(300), phone: f.optionalMobile(), gstin: f.gstin(), stateCode: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^\d{2}$/, "v.stateCode").optional()) }) }, async (input, ctx) => {
  const b = await ctx.services.branches.create(ctx.actor, input);
  revalidatePath("/settings/branches");
  return { id: b.id };
});

export const staffBranchesAction = clinicAction("staff.branches", { permission: "branch.manage", schema: z.strictObject({ staffId: f.uuid(), branchIds: z.array(f.uuid()).max(100) }) }, async (input, ctx) => {
  const staff = await ctx.services.repos.staff.findById(input.staffId);
  if (!staff) throw new NotFoundError("staff");
  await ctx.services.branches.setStaffBranches(ctx.actor, { staffId: staff.id, homeBranchId: staff.branchId, branchIds: input.branchIds });
  revalidatePath("/settings/branches");
  return { ok: true };
});

/** Switch the working branch: only to a branch this person may use (checked again on every request). */
export const switchBranchAction = clinicAction("branch.switch", { module: "extensions", schema: z.strictObject({ branchId: f.uuid() }) }, async (input, ctx) => {
  const allowed = ctx.staff ? await ctx.services.branches.allowedFor({ staffId: ctx.staff.id, homeBranchId: ctx.staff.branchId, permissions: ctx.permissions }) : [];
  if (BranchService.pick(input.branchId, allowed, "") !== input.branchId) throw new NotFoundError("branch");
  (await cookies()).set(BRANCH_COOKIE, input.branchId, { httpOnly: true, sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production" });
  revalidatePath("/", "layout");
  return { ok: true };
});
