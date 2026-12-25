import { z } from "zod";
import { f } from "@/shared/validation/fields";

export const loginSchema = z.strictObject({
  email: f.email(),
  password: z.string().min(1, "v.required").max(128, "v.tooLong"),
});

export const totpSchema = z.strictObject({
  code: z.preprocess((v) => (typeof v === "string" ? v.replace(/\s/g, "") : v), z.string().regex(/^\d{6}$/, "auth.invalidCode")),
});

export const enableTwoFactorSchema = z.strictObject({ password: z.string().min(1, "v.required").max(128) });

export const changePasswordSchema = z.strictObject({
  currentPassword: z.string().min(1, "v.required").max(128),
  newPassword: f.password(),
});
