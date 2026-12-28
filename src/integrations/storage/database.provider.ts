import type { TenantDbOrTx } from "@/shared/db/tenant";
import { NotFoundError } from "@/shared/errors";
import { signFileToken } from "./file-token";
import type { StorageProvider } from "./storage";

const KEY_PATTERN = /^[a-zA-Z0-9/_.-]+$/;

function assertKey(key: string) {
  if (!KEY_PATTERN.test(key) || key.includes("..") || key.length > 300) throw new Error("Invalid storage key");
}

/**
 * Files live in the client's own database (table StoredFile), so the client's
 * database backup holds its files too and no outside storage is needed. Links
 * are HMAC-signed with an expiry and served by /api/files/<token>.
 */
export class DatabaseStorageProvider implements StorageProvider {
  constructor(private readonly db: TenantDbOrTx) {}

  async put(key: string, body: Uint8Array, mimeType: string) {
    assertKey(key);
    const bytes = new Uint8Array(body);
    await this.db.storedFile.create({ data: { key, mimeType, sizeBytes: bytes.byteLength, bytes } });
    return { key, sizeBytes: bytes.byteLength, mimeType };
  }

  async read(key: string) {
    assertKey(key);
    const row = await this.db.storedFile.findUnique({ where: { key }, select: { bytes: true, mimeType: true } });
    return row ? { bytes: new Uint8Array(row.bytes), mimeType: row.mimeType } : null;
  }

  async get(key: string) {
    const file = await this.read(key);
    if (!file) throw new NotFoundError("file");
    return file.bytes;
  }

  async delete(key: string) {
    assertKey(key);
    await this.db.storedFile.deleteMany({ where: { key } });
  }

  async signedUrl(key: string, ttlSeconds: number, downloadName?: string) {
    assertKey(key);
    return `/api/files/${signFileToken(key, ttlSeconds, downloadName)}`;
  }
}
