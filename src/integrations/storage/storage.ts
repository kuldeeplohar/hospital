/** Private file storage. Files are never public; access is by short-lived signed links only. */
export interface StoredObject {
  key: string;
  sizeBytes: number;
  mimeType: string;
}

export interface StorageProvider {
  put(key: string, body: Uint8Array, mimeType: string): Promise<StoredObject>;
  get(key: string): Promise<Uint8Array>;
  /** The file and its type, or null when it does not exist. */
  read(key: string): Promise<{ bytes: Uint8Array; mimeType: string } | null>;
  delete(key: string): Promise<void>;
  /** A link that works for `ttlSeconds` only. Create it only after a permission check. */
  signedUrl(key: string, ttlSeconds: number, downloadName?: string): Promise<string>;
}
