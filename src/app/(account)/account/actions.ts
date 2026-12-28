"use server";
import { headers } from "next/headers";
import QRCode from "qrcode";
import { changePasswordSchema, enableTwoFactorSchema, totpSchema } from "@/modules/auth/schemas/login.schemas";
import type { ActionResult } from "@/shared/action-result";
import { auth } from "@/shared/auth/auth";
import { currentSession, requestMeta } from "@/shared/auth/context";
import { homePathForHost } from "@/shared/tenancy/home";
import { zodFieldErrors } from "@/shared/validation/fields";
import { z } from "zod";

function fail(code: string, message: string, requestId: string, fieldErrors?: Record<string, string[]>): ActionResult<never> {
  return { ok: false, error: { code, message, requestId, ...(fieldErrors ? { fieldErrors } : {}) } };
}

export async function startTwoFactorAction(raw: unknown): Promise<ActionResult<{ qrSvg: string; secret: string; backupCodes: string[] }>> {
  const meta = await requestMeta();
  if (!(await currentSession())) return fail("UNAUTHENTICATED", "errors.unauthenticated", meta.requestId);
  const parsed = enableTwoFactorSchema.safeParse(raw);
  if (!parsed.success) return fail("VALIDATION_FAILED", "errors.validation", meta.requestId, zodFieldErrors(parsed.error));
  try {
    const res = await auth().api.enableTwoFactor({ body: { password: parsed.data.password }, headers: await headers() });
    if (res.method !== "totp") return fail("TOTP_UNAVAILABLE", "errors.internal", meta.requestId);
    const secret = new URL(res.totpURI).searchParams.get("secret") ?? "";
    const qrSvg = await QRCode.toString(res.totpURI, { type: "svg", margin: 1, width: 220 });
    return { ok: true, data: { qrSvg, secret, backupCodes: res.backupCodes } };
  } catch {
    return fail("INVALID_PASSWORD", "auth.invalidCredentials", meta.requestId, { password: ["auth.invalidCredentials"] });
  }
}

export async function confirmTwoFactorAction(raw: unknown): Promise<ActionResult<{ done: true; redirectTo: string }>> {
  const meta = await requestMeta();
  const parsed = totpSchema.safeParse(raw);
  if (!parsed.success) return fail("VALIDATION_FAILED", "errors.validation", meta.requestId, zodFieldErrors(parsed.error));
  try {
    await auth().api.verifyTOTP({ body: { code: parsed.data.code }, headers: await headers() });
    return { ok: true, data: { done: true, redirectTo: homePathForHost(meta.host) } };
  } catch {
    return fail("INVALID_CODE", "auth.invalidCode", meta.requestId, { code: ["auth.invalidCode"] });
  }
}

export async function changePasswordAction(raw: unknown): Promise<ActionResult<{ done: true }>> {
  const meta = await requestMeta();
  const parsed = changePasswordSchema.safeParse(raw);
  if (!parsed.success) return fail("VALIDATION_FAILED", "errors.validation", meta.requestId, zodFieldErrors(parsed.error));
  try {
    await auth().api.changePassword({ body: { ...parsed.data, revokeOtherSessions: true }, headers: await headers() });
    return { ok: true, data: { done: true } };
  } catch {
    return fail("INVALID_PASSWORD", "auth.invalidCredentials", meta.requestId, { currentPassword: ["auth.invalidCredentials"] });
  }
}

const sessionIdSchema = z.strictObject({ sessionId: z.string().min(1).max(100) });

export async function revokeSessionAction(raw: unknown): Promise<ActionResult<{ done: true }>> {
  const meta = await requestMeta();
  const parsed = sessionIdSchema.safeParse(raw);
  if (!parsed.success) return fail("VALIDATION_FAILED", "errors.validation", meta.requestId);
  const h = await headers();
  const sessions = await auth().api.listSessions({ headers: h });
  const target = sessions.find((s) => s.id === parsed.data.sessionId);
  if (!target) return fail("NOT_FOUND", "errors.notFound", meta.requestId);
  await auth().api.revokeSession({ body: { token: target.token }, headers: h });
  return { ok: true, data: { done: true } };
}

export async function revokeOtherSessionsAction(): Promise<ActionResult<{ done: true }>> {
  await auth().api.revokeOtherSessions({ headers: await headers() });
  return { ok: true, data: { done: true } };
}
