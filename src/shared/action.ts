import "server-only";
import type { z } from "zod";
import { logger, scrubText } from "@/shared/logger";
import {
  AppError, ForbiddenError, ModuleDisabledError, ReadOnlyError, UnauthenticatedError, ValidationError, toErrorBody,
} from "@/shared/errors";
import { zodFieldErrors } from "@/shared/validation/fields";
import type { ActionResult } from "./action-result";
import { checkAccess, loadClinicContext, type AccessRequirement, type ClinicContext, type GuardFailure } from "./auth/context";

export function failureToError(f: GuardFailure): AppError {
  switch (f.reason) {
    case "UNAUTHENTICATED":
      return new UnauthenticatedError();
    case "MODULE_OFF":
      return new ModuleDisabledError(f.module ?? "unknown");
    case "READ_ONLY":
      return new ReadOnlyError();
    case "TWO_FACTOR_SETUP":
      return new ForbiddenError("errors.twoFactorRequired", "TWO_FACTOR_REQUIRED");
    case "NO_TENANT":
      return new ForbiddenError("errors.noTenant", "NO_TENANT");
    default:
      return new ForbiddenError();
  }
}

export function handleActionError(err: unknown, requestId: string, name: string): ActionResult<never> {
  const { status, body } = toErrorBody(err, requestId);
  if (status >= 500) {
    logger.error({ action: name, requestId, err: scrubText(err instanceof Error ? `${err.name}: ${err.message}` : String(err)) }, "action failed");
  }
  return { ok: false, ...body };
}

/**
 * Wraps a clinic server action: tenant + membership check on every call,
 * module and permission check, read-only check for writes, strict Zod input
 * validation (unknown fields rejected), typed error mapping.
 */
export function clinicAction<S extends z.ZodType, T>(
  name: string,
  opts: AccessRequirement & { schema: S },
  handler: (input: z.output<S>, ctx: ClinicContext) => Promise<T>,
): (raw: z.input<S>) => Promise<ActionResult<T>> {
  return async (raw) => {
    let requestId = "unknown";
    try {
      const loaded = await loadClinicContext();
      if (!loaded.ok) throw failureToError(loaded.failure);
      const ctx = loaded.ctx;
      requestId = ctx.meta.requestId;
      const failure = checkAccess(ctx, { write: true, ...opts });
      if (failure) throw failureToError(failure);
      const parsed = opts.schema.safeParse(raw);
      if (!parsed.success) throw new ValidationError(zodFieldErrors(parsed.error));
      const data = await handler(parsed.data, ctx);
      return { ok: true, data };
    } catch (err) {
      return handleActionError(err, requestId, name);
    }
  };
}
