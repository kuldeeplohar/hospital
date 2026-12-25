"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createStaffSchema, roleSchema, updateStaffSchema } from "@/modules/auth/schemas/staff.schemas";
import { settingSchemas } from "@/modules/core/domain/settings";
import { clinicAction } from "@/shared/action";

const profileInput = z.strictObject({ version: z.number().int().min(0), value: settingSchemas["clinic.profile"] });
export const saveProfileAction = clinicAction("settings.profile", { permission: "settings.manage", schema: profileInput }, async (input, ctx) => {
  const version = await ctx.services.settings.set(ctx.actor, "clinic.profile", input.value, input.version);
  revalidatePath("/settings");
  return { version };
});

const rangesInput = z.strictObject({ version: z.number().int().min(0), value: settingSchemas["clinical.ranges"] });
export const saveClinicalRangesAction = clinicAction("settings.ranges", { permission: "settings.manage", schema: rangesInput }, async (input, ctx) => {
  const version = await ctx.services.settings.set(ctx.actor, "clinical.ranges", input.value, input.version);
  revalidatePath("/settings");
  return { version };
});

export const createStaffAction = clinicAction("staff.create", { permission: "staff.manage", schema: createStaffSchema }, async (input, ctx) => {
  const staff = await ctx.services.staff.create(ctx.actor, input);
  revalidatePath("/settings/staff");
  return { id: staff.id };
});

export const updateStaffAction = clinicAction("staff.update", { permission: "staff.manage", schema: updateStaffSchema }, async (input, ctx) => {
  const staff = await ctx.services.staff.update(ctx.actor, input);
  revalidatePath("/settings/staff");
  return { version: staff.version };
});

export const saveRoleAction = clinicAction("role.save", { permission: "role.manage", schema: roleSchema }, async (input, ctx) => {
  const role = await ctx.services.staff.saveRole(ctx.actor, input);
  revalidatePath("/settings/roles");
  return { id: role.id };
});
