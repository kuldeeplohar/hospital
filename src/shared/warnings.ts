import { WarningsRequiredError, type AcknowledgedWarning, type Warning } from "./errors";

/**
 * Warn-level rules: unusual data that staff may confirm with a reason.
 * Throws if any warning lacks a reason; returns the reasons to store in the audit log.
 */
export function requireAcknowledged(warnings: Warning[], acknowledged: AcknowledgedWarning[] = []): AcknowledgedWarning[] {
  const reasons = new Map(acknowledged.filter((a) => a.reason.trim().length >= 3).map((a) => [a.code, a.reason.trim()]));
  const missing = warnings.filter((w) => !reasons.has(w.code));
  if (missing.length) throw new WarningsRequiredError(missing);
  return warnings.map((w) => ({ code: w.code, reason: reasons.get(w.code)! }));
}

export function reasonsText(acks: AcknowledgedWarning[]): string | null {
  return acks.length ? acks.map((a) => `${a.code}: ${a.reason}`).join("; ") : null;
}
