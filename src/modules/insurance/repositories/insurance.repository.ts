import type { IsoDate } from "@/shared/dates";

export interface InsurerRow { id: string; name: string; kind: string; requiredDocs: string[]; active: boolean }
export interface PolicyRow {
  id: string; patientId: string; insurerId: string; tpaId: string | null; policyNumber: string; memberId: string | null; holderName: string;
  validFrom: IsoDate; validTo: IsoDate; sumInsuredPaise: number | null; active: boolean;
}
export interface PreAuthRow {
  id: string; number: string; policyId: string; patientId: string; encounterId: string; admissionId: string | null; requestedPaise: number; approvedPaise: number | null;
  status: string; insurerRef: string | null; notes: string | null; requestedAt: Date; decidedAt: Date | null; version: number;
}
export interface ClaimRow {
  id: string; number: string; policyId: string; patientId: string; invoiceId: string; preAuthId: string | null; claimedPaise: number; approvedPaise: number | null;
  settledPaise: number; tdsPaise: number; disallowedPaise: number; status: string; insurerRef: string | null; settlementRef: string | null;
  submittedAt: Date | null; settledAt: Date | null; closeReason: string | null; version: number;
}
export interface ClaimDocumentRow { id: string; kind: string; documentId: string; createdAt: Date }
export interface ClaimQueryRow { id: string; question: string; raisedAt: Date; response: string | null; respondedAt: Date | null }

export interface InsuranceRepository {
  insurers(): Promise<InsurerRow[]>;
  findInsurer(id: string): Promise<InsurerRow | null>;
  createInsurer(data: { name: string; kind: string; requiredDocs: string[] }, actorId: string): Promise<{ id: string }>;
  policiesForPatients(patientIds: string[]): Promise<PolicyRow[]>;
  findPolicy(id: string): Promise<PolicyRow | null>;
  createPolicy(data: Omit<PolicyRow, "id" | "active">, actorId: string): Promise<PolicyRow>;
  createPreAuth(data: Omit<PreAuthRow, "id" | "approvedPaise" | "status" | "decidedAt" | "version" | "insurerRef">, actorId: string): Promise<PreAuthRow>;
  findPreAuth(id: string): Promise<PreAuthRow | null>;
  preAuthsForEncounter(encounterId: string): Promise<PreAuthRow[]>;
  updatePreAuth(id: string, expectedVersion: number, data: Partial<Pick<PreAuthRow, "status" | "approvedPaise" | "decidedAt" | "insurerRef" | "notes">>): Promise<PreAuthRow>;
  createClaim(data: Pick<ClaimRow, "number" | "policyId" | "patientId" | "invoiceId" | "preAuthId" | "claimedPaise">, actorId: string): Promise<ClaimRow>;
  findClaim(id: string): Promise<ClaimRow | null>;
  /** Locks claim rows of an invoice (FOR UPDATE) so two claims cannot both pass the bill limit. */
  lockClaimsForInvoice(invoiceId: string): Promise<ClaimRow[]>;
  claimsForInvoices(invoiceIds: string[]): Promise<ClaimRow[]>;
  listClaims(params: { status?: string; limit: number }): Promise<ClaimRow[]>;
  updateClaim(id: string, expectedVersion: number, data: Partial<Omit<ClaimRow, "id" | "number" | "policyId" | "patientId" | "invoiceId" | "version">>): Promise<ClaimRow>;
  addDocument(data: { claimId: string; kind: string; documentId: string }, actorId: string): Promise<void>;
  documents(claimId: string): Promise<ClaimDocumentRow[]>;
  addQuery(data: { claimId: string; question: string; raisedAt: Date }, actorId: string): Promise<{ id: string }>;
  answerQuery(id: string, response: string, actorId: string): Promise<boolean>;
  queries(claimId: string): Promise<ClaimQueryRow[]>;
}
