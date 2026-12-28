import { createHmac } from "node:crypto";
import { safeEqual } from "@/shared/crypto";
import { env } from "@/shared/env";

/**
 * Short-lived file links. The token names the file key (which starts with the
 * client id), an expiry and an optional download name, signed with AUTH_SECRET.
 */
function sign(payload: string): string {
  return createHmac("sha256", env().AUTH_SECRET).update(`file-link:${payload}`).digest("base64url");
}

export function signFileToken(key: string, ttlSeconds: number, downloadName?: string, now = Date.now()): string {
  const exp = Math.floor(now / 1000) + ttlSeconds;
  const payload = Buffer.from(JSON.stringify({ k: key, e: exp, n: downloadName ?? null })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

/** The file a valid, unexpired token points to; null for a wrong, changed or expired token. */
export function verifyFileToken(token: string, now = Date.now()): { clientId: string; key: string; name: string | null } | null {
  const [payload, sig, extra] = token.split(".");
  if (!payload || !sig || extra !== undefined) return null;
  if (!safeEqual(sig, sign(payload))) return null;
  let data: { k?: unknown; e?: unknown; n?: unknown };
  try {
    data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as typeof data;
  } catch {
    return null;
  }
  if (typeof data.k !== "string" || typeof data.e !== "number" || data.e < Math.floor(now / 1000)) return null;
  const clientId = data.k.split("/")[0];
  if (!clientId) return null;
  return { clientId, key: data.k, name: typeof data.n === "string" ? data.n : null };
}
