/**
 * Runs once when the server starts: validate environment variables so a
 * misconfigured deployment fails immediately with a clear message.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { loadEnv } = await import("@/shared/env");
    loadEnv();
  }
}

/** Server errors are logged as structured JSON with personal data scrubbed. */
export async function onRequestError(err: unknown, request: { path: string; method: string }) {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { logger, scrubText } = await import("@/shared/logger");
  const e = err as { message?: string; digest?: string; name?: string };
  logger.error({ path: request.path.replace(/[0-9a-f-]{36}/gi, ":id"), method: request.method, digest: e.digest, err: scrubText(`${e.name ?? "Error"}: ${e.message ?? ""}`) }, "request error");
}
