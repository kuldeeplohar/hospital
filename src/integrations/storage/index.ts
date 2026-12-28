import "server-only";
import type { TenantDbOrTx } from "@/shared/db/tenant";
import { DatabaseStorageProvider } from "./database.provider";
import type { StorageProvider } from "./storage";

export { verifyFileToken } from "./file-token";

/** File storage of one client: its own database. */
export function storage(db: TenantDbOrTx): StorageProvider {
  return new DatabaseStorageProvider(db);
}

/** Random, unguessable file key inside the client's own prefix. */
export function objectKey(clientId: string, kind: string, ext: string): string {
  return `${clientId}/${kind}/${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${ext}`;
}

export const SIGNED_URL_TTL_SECONDS = 300;
