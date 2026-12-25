import { createHmac } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { safeEqual } from "@/shared/crypto";
import type { StorageProvider } from "./storage";

/**
 * Development storage on the local disk. Links are HMAC-signed with an expiry
 * and served by /api/files/<token>. Never used in production.
 */
export class LocalStorageProvider implements StorageProvider {
  constructor(private readonly root: string, private readonly secret: string, private readonly baseUrl: string) {}

  private file(key: string) {
    if (!/^[a-zA-Z0-9/_.-]+$/.test(key) || key.includes("..")) throw new Error("Invalid storage key");
    return path.join(this.root, key);
  }

  async put(key: string, body: Uint8Array, mimeType: string) {
    const f = this.file(key);
    await mkdir(path.dirname(f), { recursive: true });
    await writeFile(f, body);
    await writeFile(`${f}.meta`, JSON.stringify({ mimeType }));
    return { key, sizeBytes: body.byteLength, mimeType };
  }
  async get(key: string) {
    return new Uint8Array(await readFile(this.file(key)));
  }
  async mime(key: string): Promise<string> {
    try {
      return (JSON.parse(await readFile(`${this.file(key)}.meta`, "utf8")) as { mimeType: string }).mimeType;
    } catch {
      return "application/octet-stream";
    }
  }
  async delete(key: string) {
    await rm(this.file(key), { force: true });
    await rm(`${this.file(key)}.meta`, { force: true });
  }
  async signedUrl(key: string, ttlSeconds: number, downloadName?: string) {
    const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
    const payload = Buffer.from(JSON.stringify({ k: key, e: exp, n: downloadName ?? null })).toString("base64url");
    const sig = createHmac("sha256", this.secret).update(payload).digest("base64url");
    return `${this.baseUrl}/api/files/${payload}.${sig}`;
  }
  verify(token: string): { key: string; name: string | null } | null {
    const [payload, sig] = token.split(".");
    if (!payload || !sig) return null;
    const expected = createHmac("sha256", this.secret).update(payload).digest("base64url");
    if (!safeEqual(sig, expected)) return null;
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { k: string; e: number; n: string | null };
    if (data.e < Math.floor(Date.now() / 1000)) return null;
    return { key: data.k, name: data.n };
  }
}
