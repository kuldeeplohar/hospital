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

import { createControlRepositories } from "@/modules/platform/repositories/control.prisma.repository";
import { controlDb } from "@/shared/db/control";
import { randomToken } from "@/shared/crypto";
import { f } from "@/shared/validation/fields";

export const createDisplayAction = clinicAction("display.create", { permission: "display.manage", schema: z.strictObject({ label: f.text(60) }) }, async (input, ctx) => {
  const token = randomToken(24);
  await createControlRepositories(controlDb()).displays.create(ctx.tenant.client.id, input.label, token);
  await ctx.services.repos.audit.append(ctx.actor, { action: "display.create", entity: "TvDisplay", after: { label: input.label } });
  revalidatePath("/settings/displays");
  return { ok: true };
});

export const revokeDisplayAction = clinicAction("display.revoke", { permission: "display.manage", schema: z.strictObject({ token: z.string().min(20).max(100) }) }, async (input, ctx) => {
  await createControlRepositories(controlDb()).displays.revoke(ctx.tenant.client.id, input.token);
  await ctx.services.repos.audit.append(ctx.actor, { action: "display.revoke", entity: "TvDisplay" });
  revalidatePath("/settings/displays");
  return { ok: true };
});

const websiteInput = z.strictObject({ version: z.number().int().min(0), value: settingSchemas.website });
export const saveWebsiteAction = clinicAction("settings.website", { permission: "website.manage", schema: websiteInput }, async (input, ctx) => {
  const version = await ctx.services.settings.set(ctx.actor, "website", input.value, input.version);
  revalidatePath("/settings/website");
  return { version };
});

const consentInput = z.strictObject({ patientId: f.uuid(), kind: z.enum(["ESSENTIAL_MESSAGES", "MARKETING", "DATA_PROCESSING"]), granted: z.boolean() });
export const recordConsentAction = clinicAction("consent.record", { permission: ["consent.manage", "patient.update"], schema: consentInput }, async (input, ctx) => {
  const patient = await ctx.services.patients.get(input.patientId);
  const text = await ctx.services.settings.get("consent.text");
  await ctx.services.messaging.recordConsent(ctx.actor, { patientId: patient.id, phone: patient.phone, kind: input.kind, granted: input.granted, textVersion: text.version, source: "reception" });
  revalidatePath(`/patients/${patient.id}`);
  return { ok: true };
});
