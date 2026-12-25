import "server-only";
import { redirect } from "next/navigation";
import type { PlatformActor } from "@/modules/platform/services/client.service";
import { ForbiddenError, UnauthenticatedError, ValidationError, toErrorBody } from "@/shared/errors";
import { zodFieldErrors } from "@/shared/validation/fields";
import type { ActionResult } from "@/shared/action-result";
import type { z } from "zod";
import { env } from "@/shared/env";
import { classifyHost } from "@/shared/tenancy/resolve";
import { currentUser, requestMeta } from "./context";
import { logger, scrubText } from "@/shared/logger";

/** Super admin / support: only on the admin host, with two-step verification on. */
export async function loadPlatformActor(): Promise<{ ok: true; actor: PlatformActor } | { ok: false; reason: "UNAUTHENTICATED" | "FORBIDDEN" | "TWO_FACTOR_SETUP" }> {
  const meta = await requestMeta();
  const host = classifyHost(meta.host);
  if (host.kind !== "admin" && !env().SINGLE_TENANT) return { ok: false, reason: "FORBIDDEN" };
  const user = await currentUser();
  if (!user) return { ok: false, reason: "UNAUTHENTICATED" };
  if (!user.platformRole) return { ok: false, reason: "FORBIDDEN" };
  if (!user.twoFactorEnabled) return { ok: false, reason: "TWO_FACTOR_SETUP" };
  return { ok: true, actor: { userId: user.id, name: user.name, platformRole: user.platformRole, ip: meta.ip, requestId: meta.requestId } };
}

export async function requirePlatformPage(): Promise<PlatformActor> {
  const r = await loadPlatformActor();
  if (r.ok) return r.actor;
  if (r.reason === "UNAUTHENTICATED") redirect("/login");
  if (r.reason === "TWO_FACTOR_SETUP") redirect("/account/security?setup=1");
  throw new ForbiddenError();
}

export function platformAction<S extends z.ZodType, T>(
  name: string,
  schema: S,
  handler: (input: z.output<S>, actor: PlatformActor) => Promise<T>,
): (raw: z.input<S>) => Promise<ActionResult<T>> {
  return async (raw) => {
    const meta = await requestMeta();
    try {
      const r = await loadPlatformActor();
      if (!r.ok) throw r.reason === "UNAUTHENTICATED" ? new UnauthenticatedError() : new ForbiddenError(r.reason === "TWO_FACTOR_SETUP" ? "errors.twoFactorRequired" : "errors.forbidden");
      const parsed = schema.safeParse(raw);
      if (!parsed.success) throw new ValidationError(zodFieldErrors(parsed.error));
      return { ok: true, data: await handler(parsed.data, r.actor) };
    } catch (err) {
      const { status, body } = toErrorBody(err, meta.requestId);
      if (status >= 500) logger.error({ action: name, requestId: meta.requestId, err: scrubText(String(err)) }, "platform action failed");
      return { ok: false, ...body };
    }
  };
}
