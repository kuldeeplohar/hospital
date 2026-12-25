import { z } from "zod";
import { f } from "@/shared/validation/fields";

export const createStaffSchema = z.strictObject({
  name: f.name(),
  email: f.email(),
  phone: f.optionalMobile(),
  password: f.password(),
  roleIds: z.array(f.uuid()).min(1, "v.roles.required").max(10),
  departmentId: f.optionalUuid(),
});
export type CreateStaffInput = z.output<typeof createStaffSchema>;

export const updateStaffSchema = z.strictObject({
  staffId: f.uuid(),
  version: z.number().int().min(0),
  name: f.name(),
  phone: f.optionalMobile(),
  roleIds: z.array(f.uuid()).min(1, "v.roles.required").max(10),
  active: z.boolean(),
  reason: f.optionalText(300),
});
export type UpdateStaffInput = z.output<typeof updateStaffSchema>;

export const roleSchema = z.strictObject({
  roleId: f.optionalUuid(),
  version: z.number().int().min(0).optional(),
  name: f.text(60),
  permissions: z.array(z.string().max(60)).max(200),
});
export type RoleInput = z.output<typeof roleSchema>;
