export function newKey(): string {
  return crypto.randomUUID().replace(/-/g, "");
}
