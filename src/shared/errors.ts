/**
 * Typed application errors. Services throw these; one mapper (toErrorBody)
 * turns any error into { error: { code, message, fieldErrors?, requestId } }.
 * Messages are translation keys; the UI translates them.
 */
export type FieldErrors = Record<string, string[]>;

export interface Warning {
  code: string;
  /** Translation key for the message shown to staff. */
  message: string;
  params?: Record<string, string | number>;
}

export interface AcknowledgedWarning {
  code: string;
  reason: string;
}

export class AppError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number = 400,
    public readonly fieldErrors?: FieldErrors,
    public readonly params?: Record<string, string | number>,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends AppError {
  constructor(fieldErrors: FieldErrors, message = "errors.validation") {
    super("VALIDATION_FAILED", message, 422, fieldErrors);
  }
}

/** A business rule says "no" (Block level). */
export class BlockedError extends AppError {
  constructor(code: string, message: string, field?: string, params?: Record<string, string | number>) {
    super(code, message, 422, field ? { [field]: [message] } : undefined, params);
  }
}

/** Unusual data: staff may continue only after giving a reason per warning. */
export class WarningsRequiredError extends AppError {
  constructor(public readonly warnings: Warning[]) {
    super("WARNINGS_REQUIRE_REASON", "errors.warningsRequireReason", 409);
  }
}

export class NotFoundError extends AppError {
  constructor(entity: string) {
    super("NOT_FOUND", "errors.notFound", 404, undefined, { entity });
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "errors.forbidden", code = "FORBIDDEN") {
    super(code, message, 403);
  }
}

export class UnauthenticatedError extends AppError {
  constructor() {
    super("UNAUTHENTICATED", "errors.unauthenticated", 401);
  }
}

export class ModuleDisabledError extends AppError {
  constructor(moduleKey: string) {
    super("MODULE_DISABLED", "errors.moduleDisabled", 403, undefined, { module: moduleKey });
  }
}

export class ReadOnlyError extends AppError {
  constructor() {
    super("CLIENT_READ_ONLY", "errors.readOnly", 403);
  }
}

export class ConflictError extends AppError {
  constructor(code = "CONFLICT", message = "errors.conflict") {
    super(code, message, 409);
  }
}

/** Optimistic locking: someone else saved first. */
export class StaleVersionError extends ConflictError {
  constructor() {
    super("STALE_VERSION", "errors.staleVersion");
  }
}

export class RateLimitedError extends AppError {
  constructor() {
    super("RATE_LIMITED", "errors.rateLimited", 429);
  }
}

export interface ErrorBody {
  error: {
    code: string;
    message: string;
    fieldErrors?: FieldErrors;
    warnings?: Warning[];
    params?: Record<string, string | number>;
    requestId: string;
  };
}

/** Postgres error helpers, used by repositories to translate DB errors. */
export function pgErrorCode(err: unknown): string | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const e = err as { code?: unknown; meta?: { code?: unknown; driverAdapterError?: { cause?: { originalCode?: unknown } } }; cause?: unknown };
  const candidates = [
    e.meta?.driverAdapterError?.cause?.originalCode,
    e.meta?.code,
    (e.cause as { code?: unknown } | undefined)?.code,
    (e.cause as { originalCode?: unknown } | undefined)?.originalCode,
    e.code,
  ];
  for (const c of candidates) if (typeof c === "string" && /^[0-9A-Z]{5}$/.test(c)) return c;
  const text = String((err as { message?: unknown }).message ?? "");
  if (text.includes("conflicting key value violates exclusion constraint") || text.includes("23P01")) return "23P01";
  if (text.includes("Unique constraint failed") || text.includes("duplicate key value")) return "23505";
  if (text.includes("SETU_IMMUTABLE")) return "P0001";
  if (text.includes("violates check constraint")) return "23514";
  if (text.includes("could not serialize") || text.includes("40001")) return "40001";
  if (text.includes("deadlock detected") || text.includes("40P01")) return "40P01";
  return undefined;
}

export function isUniqueViolation(err: unknown): boolean {
  const code = pgErrorCode(err);
  return code === "23505" || (err as { code?: string } | null)?.code === "P2002";
}
export function isExclusionViolation(err: unknown): boolean {
  return pgErrorCode(err) === "23P01";
}
export function isImmutableViolation(err: unknown): boolean {
  return pgErrorCode(err) === "P0001";
}
export function isCheckViolation(err: unknown): boolean {
  return pgErrorCode(err) === "23514";
}
export function isRetryableTxError(err: unknown): boolean {
  const code = pgErrorCode(err);
  return code === "40001" || code === "40P01" || (err as { code?: string } | null)?.code === "P2034";
}

export function toErrorBody(err: unknown, requestId: string): { status: number; body: ErrorBody } {
  if (err instanceof WarningsRequiredError) {
    return { status: err.status, body: { error: { code: err.code, message: err.message, warnings: err.warnings, requestId } } };
  }
  if (err instanceof AppError) {
    return {
      status: err.status,
      body: {
        error: {
          code: err.code,
          message: err.message,
          ...(err.fieldErrors ? { fieldErrors: err.fieldErrors } : {}),
          ...(err.params ? { params: err.params } : {}),
          requestId,
        },
      },
    };
  }
  if (isImmutableViolation(err)) {
    return { status: 409, body: { error: { code: "IMMUTABLE_RECORD", message: "errors.immutable", requestId } } };
  }
  return { status: 500, body: { error: { code: "INTERNAL", message: "errors.internal", requestId } } };
}
