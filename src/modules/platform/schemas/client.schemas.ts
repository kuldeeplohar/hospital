import { z } from "zod";
import { CLIENT_TYPES, MODULE_KEYS } from "@/modules/registry";
import { f } from "@/shared/validation/fields";

export const createClientSchema = z.strictObject({
  name: f.text(120),
  slug: z.preprocess(
    (v) => (typeof v === "string" ? v.trim().toLowerCase() : v),
    z.string().regex(/^[a-z0-9][a-z0-9-]{1,40}$/, "v.slug").refine((s) => !["admin", "www", "api", "app", "static"].includes(s), "v.slug.reserved"),
  ),
  type: z.enum(CLIENT_TYPES),
  renewalDate: f.optionalIsoDate(),
  ownerName: f.name(),
  ownerEmail: f.email(),
  ownerPassword: f.password(),
});
export type CreateClientInput = z.output<typeof createClientSchema>;

export const updateClientSchema = z.strictObject({
  clientId: f.uuid(),
  version: z.number().int().min(0),
  name: f.text(120),
  type: z.enum(CLIENT_TYPES),
  plan: f.text(40),
  renewalDate: f.optionalIsoDate(),
  noticeDays: f.int(0, 90),
  status: z.enum(["ACTIVE", "READ_ONLY", "SUSPENDED"]),
  reason: f.reason(),
});
export type UpdateClientInput = z.output<typeof updateClientSchema>;

export const setModuleSchema = z.strictObject({
  clientId: f.uuid(),
  moduleKey: z.enum(MODULE_KEYS as [string, ...string[]]),
  enabled: z.boolean(),
});
export type SetModuleInput = z.output<typeof setModuleSchema>;

export const supportRequestSchema = z.strictObject({ clientId: f.uuid(), reason: f.reason() });
export const supportApproveSchema = z.strictObject({ grantId: f.uuid(), hours: f.int(1, 72) });
