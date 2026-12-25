/** Result of a server action. Safe to import in client components. */
import type { ErrorBody } from "./errors";

export type ActionResult<T> = { ok: true; data: T } | ({ ok: false } & ErrorBody);

export function isActionError<T>(r: ActionResult<T>): r is { ok: false } & ErrorBody {
  return !r.ok;
}
