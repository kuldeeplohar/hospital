"use server";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { PATIENT_SESSION_COOKIE } from "@/modules/patient-app/domain/types";
import { rateLimit } from "@/shared/db/rate-limit";
import { publicAction } from "@/shared/public-action";
import { getLocale } from "@/shared/i18n/server";

const phoneSchema = z.strictObject({ phone: z.string().min(10).max(20) });
const verifySchema = z.strictObject({ phone: z.string().min(10).max(20), code: z.string().min(6).max(6) });

export const requestCodeAction = publicAction("patient-app.code", { schema: phoneSchema, module: "website", write: true, limit: { max: 10, windowSeconds: 900 } }, async (input, ctx) => {
  await ctx.services.patientApp.requestCode(input.phone, await getLocale());
  return { ok: true };
});

export const verifyCodeAction = publicAction("patient-app.verify", { schema: verifySchema, module: "website", write: true, limit: { max: 20, windowSeconds: 900 } }, async (input, ctx) => {
  const { token, expiresAt } = await ctx.services.patientApp.verifyCode(input.phone, input.code);
  const secure = (await headers()).get("x-forwarded-proto") === "https" || process.env.NODE_ENV === "production";
  (await cookies()).set(PATIENT_SESSION_COOKIE, token, { httpOnly: true, secure, sameSite: "lax", path: "/app", expires: expiresAt });
  return { ok: true };
});

export async function patientSignOutAction() {
  const store = await cookies();
  const token = store.get(PATIENT_SESSION_COOKIE)?.value;
  const { loadPatientContext } = await import("@/shared/auth/patient");
  const ctx = await loadPatientContext();
  if (ctx && token && (await rateLimit(`patient-signout:${ctx.meta.ip ?? "x"}`, 30, 60))) await ctx.services.patientApp.signOut(token);
  store.delete({ name: PATIENT_SESSION_COOKIE, path: "/app" });
  redirect("/app/login");
}
