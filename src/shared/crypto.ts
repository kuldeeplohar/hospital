import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * AES-256-GCM with versioned keys. Ciphertext format: "<version>:<iv>:<tag>:<data>"
 * (base64url parts). New data is always encrypted with the highest key version;
 * old versions stay readable until data is re-encrypted.
 */
export type KeyRing = Map<string, Buffer>;

export function parseKeyRing(raw: string): KeyRing {
  const ring: KeyRing = new Map();
  for (const part of raw.split(",")) {
    const [version, key] = part.trim().split(":");
    if (!version || !key) throw new Error("Malformed encryption key entry");
    const buf = Buffer.from(key, "base64");
    if (buf.length !== 32) throw new Error(`Encryption key ${version} is not 32 bytes`);
    ring.set(version, buf);
  }
  if (ring.size === 0) throw new Error("No encryption keys configured");
  return ring;
}

function currentVersion(ring: KeyRing): string {
  return [...ring.keys()].sort((a, b) => Number(b.slice(1)) - Number(a.slice(1)))[0]!;
}

export function encrypt(plain: string, ring: KeyRing): string {
  const version = currentVersion(ring);
  const key = ring.get(version)!;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [version, iv.toString("base64url"), tag.toString("base64url"), data.toString("base64url")].join(":");
}

export function decrypt(payload: string, ring: KeyRing): string {
  const [version, iv, tag, data] = payload.split(":");
  if (!version || !iv || !tag || data === undefined) throw new Error("Malformed ciphertext");
  const key = ring.get(version);
  if (!key) throw new Error(`Unknown encryption key version ${version}`);
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

export function needsReencryption(payload: string, ring: KeyRing): boolean {
  return payload.split(":")[0] !== currentVersion(ring);
}

/** Shows only the last 4 characters of a secret. */
export function maskSecret(secret: string): string {
  if (secret.length <= 4) return "••••";
  return `••••${secret.slice(-4)}`;
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

let ring: KeyRing | undefined;
export function keyRing(): KeyRing {
  ring ??= parseKeyRing(process.env.ENCRYPTION_KEYS ?? "");
  return ring;
}
