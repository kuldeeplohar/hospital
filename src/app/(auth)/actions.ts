"use server";
import { headers } from "next/headers";
import { APIError } from "better-auth/api";
import { createControlRepositories } from "@/modules/platform/repositories/control.prisma.repository";
import { loginSchema, totpSchema } from "@/modules/auth/schemas/login.schemas";
import type { ActionResult } from "@/shared/action-result";
import { auth } from "@/shared/auth/auth";
import { requestMeta } from "@/shared/auth/context";
import { controlDb } from "@/shared/db/control";
import { env } from "@/shared/env";
import { createTenantContainer } from "@/shared/container";
import { classifyHost, resolveTenantByHost } from "@/shared/tenancy/resolve";
import { zodFieldErrors } from "@/shared/validation/fields";

type LoginData = { next: "two-factor" | "done"; redirectTo: string };

function fail(code: string, message: string, requestId: string, fieldErrors?: Record<string, string[]>): ActionResult<never> {
  return { ok: false, error: { code, message, requestId, ...(fieldErrors ? { fieldErrors } : {}) } };
}

/** After a session exists, prove the user belongs to this host; otherwise sign out at once. */
async function assertBelongsHere(userId: string): Promise<string | null> {
  const meta = await requestMeta();
  const repos = createControlRepositories(controlDb());
  const user = await repos.users.findById(userId);
  if (!user) return null;
  const host = classifyHost(meta.host);
  if (host.kind === "admin" || (host.kind === "platform" && !env().SINGLE_TENANT)) {
    return user.platformRole ? "/admin" : null;
  }
  const tenant = await resolveTenantByHost(meta.host);
  if (!tenant) return null;
  const membership = await repos.memberships.find(userId, tenant.client.id);
  if (membership?.status === "ACTIVE") {
    const staff = await createTenantContainer(tenant.db).repos.staff.findByUserId(userId);
    return staff?.active ? "/dashboard" : null;
  }
  // One-client install (SINGLE_TENANT): the platform console is served on this same address.
  if (env().SINGLE_TENANT && host.kind === "platform" && user.platformRole) return "/admin";
  if (user.platformRole && (await repos.support.activeGrant(tenant.client.id, userId, new Date()))) return "/dashboard";
  return null;
}

async function signOutNow() {
  try {
    await auth().api.signOut({ headers: await headers() });
  } catch {
    /* already signed out */
  }
}

export async function signInAction(raw: unknown): Promise<ActionResult<LoginData>> {
  const meta = await requestMeta();
  const parsed = loginSchema.safeParse(raw);
  if (!parsed.success) return fail("VALIDATION_FAILED", "errors.validation", meta.requestId, zodFieldErrors(parsed.error));
  try {
    const res = await auth().api.signInEmail({ body: { email: parsed.data.email, password: parsed.data.password, rememberMe: false }, headers: await headers() });
    if ("twoFactorRedirect" in res && res.twoFactorRedirect) return { ok: true, data: { next: "two-factor", redirectTo: "/two-factor" } };
    const userId = "user" in res ? res.user.id : null;
    const target = userId ? await assertBelongsHere(userId) : null;
    if (!target) {
      await signOutNow();
      return fail("INVALID_CREDENTIALS", "auth.invalidCredentials", meta.requestId);
    }
    return { ok: true, data: { next: "done", redirectTo: target } };
  } catch (err) {
    if (err instanceof APIError && err.statusCode === 429) return fail("RATE_LIMITED", "auth.rateLimited", meta.requestId);
    return fail("INVALID_CREDENTIALS", "auth.invalidCredentials", meta.requestId);
  }
}

export async function verifyTotpAction(raw: unknown): Promise<ActionResult<LoginData>> {
  const meta = await requestMeta();
  const parsed = totpSchema.safeParse(raw);
  if (!parsed.success) return fail("VALIDATION_FAILED", "errors.validation", meta.requestId, zodFieldErrors(parsed.error));
  try {
    const res = await auth().api.verifyTOTP({ body: { code: parsed.data.code, trustDevice: false }, headers: await headers() });
    const userId = (res as { user?: { id: string } }).user?.id;
    const target = userId ? await assertBelongsHere(userId) : null;
    if (!target) {
      await signOutNow();
      return fail("INVALID_CREDENTIALS", "auth.invalidCredentials", meta.requestId);
    }
    return { ok: true, data: { next: "done", redirectTo: target } };
  } catch (err) {
    if (err instanceof APIError && err.statusCode === 429) return fail("RATE_LIMITED", "auth.rateLimited", meta.requestId);
    return fail("INVALID_CODE", "auth.invalidCode", meta.requestId, { code: ["auth.invalidCode"] });
  }
}

export async function signOutAction(): Promise<void> {
  await signOutNow();
}
