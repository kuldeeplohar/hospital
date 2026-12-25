/** Private object storage. Files are never public; access is by short-lived signed links only. */
export interface StoredObject {
  key: string;
  sizeBytes: number;
  mimeType: string;
}

export interface StorageProvider {
  put(key: string, body: Uint8Array, mimeType: string): Promise<StoredObject>;
  get(key: string): Promise<Uint8Array>;
  delete(key: string): Promise<void>;
  /** A link that works for `ttlSeconds` only. Create it only after a permission check. */
  signedUrl(key: string, ttlSeconds: number, downloadName?: string): Promise<string>;
}
