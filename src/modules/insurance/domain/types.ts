import type { IsoDate } from "@/shared/dates";

export const PREAUTH_STATUSES = ["SUBMITTED", "QUERY", "APPROVED", "PARTIAL", "REJECTED", "CANCELLED"] as const;
export type PreAuthStatus = (typeof PREAUTH_STATUSES)[number];
export const CLAIM_STATUSES = ["DRAFT", "SUBMITTED", "QUERY", "APPROVED", "SETTLED", "REJECTED", "CANCELLED"] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];
/** Claims in these states still expect money from the insurer. */
export const OPEN_CLAIM_STATUSES: readonly ClaimStatus[] = ["DRAFT", "SUBMITTED", "QUERY", "APPROVED"];
export const DOCUMENT_KINDS = ["POLICY_COPY", "ID_PROOF", "PRESCRIPTION", "LAB_REPORT", "RADIOLOGY_REPORT", "DISCHARGE_SUMMARY", "FINAL_BILL", "PREAUTH_LETTER", "OTHER"] as const;
export type ClaimDocumentKind = (typeof DOCUMENT_KINDS)[number];

/** A policy covers a date when the date lies within its validity (both ends inclusive). */
export function policyCovers(policy: { validFrom: IsoDate; validTo: IsoDate; active: boolean }, date: IsoDate): boolean {
  return policy.active && policy.validFrom <= date && date <= policy.validTo;
}

/**
 * What the insurer is still expected to pay on a claim: the approved amount
 * (or the claimed amount while undecided) minus what it already paid.
 * Settled, rejected and cancelled claims expect nothing more: any shortfall
 * is the patient's.
 */
export function insurerExpected(claim: { status: string; claimedPaise: number; approvedPaise: number | null; settledPaise: number; tdsPaise: number }): number {
  if (!OPEN_CLAIM_STATUSES.includes(claim.status as ClaimStatus)) return 0;
  const base = claim.approvedPaise ?? claim.claimedPaise;
  return Math.max(0, base - claim.settledPaise - claim.tdsPaise);
}

/**
 * Splits an invoice's remaining due between insurer and patient. The insurer
 * part can never exceed the due itself; the rest is the patient's.
 */
export function splitDue(invoiceDuePaise: number, insurerOutstandingPaise: number): { insurer: number; patient: number } {
  const insurer = Math.min(Math.max(0, insurerOutstandingPaise), Math.max(0, invoiceDuePaise));
  return { insurer, patient: Math.max(0, invoiceDuePaise - insurer) };
}

/** Documents a claim needs before submission: the insurer's list plus system documents for admissions. */
export function missingDocuments(required: readonly string[], attached: readonly string[], system: { finalBill: boolean; dischargeSummary: boolean | null }): string[] {
  const have = new Set(attached);
  if (system.finalBill) have.add("FINAL_BILL");
  if (system.dischargeSummary) have.add("DISCHARGE_SUMMARY");
  const need = new Set(required);
  need.add("FINAL_BILL");
  if (system.dischargeSummary !== null) need.add("DISCHARGE_SUMMARY");
  return [...need].filter((k) => !have.has(k));
}
