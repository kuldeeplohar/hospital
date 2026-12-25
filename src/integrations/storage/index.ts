import "server-only";
import path from "node:path";
import { env } from "@/shared/env";
import { LocalStorageProvider } from "./local.provider";
import { S3StorageProvider } from "./s3.provider";
import type { StorageProvider } from "./storage";

let provider: StorageProvider | undefined;

export function storage(): StorageProvider {
  if (provider) return provider;
  const e = env();
  provider = e.S3_BUCKET
    ? new S3StorageProvider(e.S3_BUCKET, { endpoint: e.S3_ENDPOINT || undefined, region: e.S3_REGION, accessKeyId: e.S3_ACCESS_KEY_ID, secretAccessKey: e.S3_SECRET_ACCESS_KEY })
    : new LocalStorageProvider(path.resolve(e.LOCAL_STORAGE_DIR), e.AUTH_SECRET, "");
  return provider;
}

export function localStorage(): LocalStorageProvider | null {
  const s = storage();
  return s instanceof LocalStorageProvider ? s : null;
}

/** Random, unguessable object key inside the client's own prefix. */
export function objectKey(clientId: string, kind: string, ext: string): string {
  return `${clientId}/${kind}/${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${ext}`;
}

export const SIGNED_URL_TTL_SECONDS = 300;
