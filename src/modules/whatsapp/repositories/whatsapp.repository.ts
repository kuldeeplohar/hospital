import type { OutboxPayload, OutboxRecord } from "../domain/types";

export interface NewOutbox {
  branchId: string | null;
  kind: string;
  toPhone: string;
  patientId: string | null;
  templateKey: string | null;
  payload: OutboxPayload;
  essential: boolean;
  dedupeKey: string;
}

export interface ConversationRow {
  phone: string;
  step: string;
  language: string;
  data: Record<string, unknown>;
  invalidCount: number;
  humanTakeover: boolean;
  lastInboundAt: Date | null;
  version: number;
  updatedAt: Date;
}

export interface WhatsAppRepository {
  /** Never creates two messages for the same dedupe key. */
  enqueue(data: NewOutbox): Promise<{ id: string | null; duplicate: boolean }>;
  /** Claims due messages with FOR UPDATE SKIP LOCKED, so two workers never take the same one. */
  claimDue(now: Date, limit: number, lockSeconds: number): Promise<OutboxRecord[]>;
  markSent(id: string, providerMessageId: string, at: Date, costCentiPaise?: number | null): Promise<void>;
  markRetry(id: string, nextAttemptAt: Date, errorCode: string): Promise<void>;
  markFailed(id: string, errorCode: string): Promise<void>;
  /** SENDING rows whose lock expired: the send result is unknown, so they are failed for staff review (never resent automatically). */
  failStaleSending(now: Date): Promise<number>;
  retry(id: string): Promise<boolean>;
  findOutbox(id: string): Promise<OutboxRecord | null>;
  list(params: { status?: OutboxRecord["status"]; limit: number }): Promise<OutboxRecord[]>;
  /** The newest provider-account problem (balance, plan, login) seen since `since`, if any. */
  latestAccountProblem(codes: string[], since: Date): Promise<{ code: string; at: Date } | null>;
  /** Messages sent and what the provider charged between two instants (outbox only). */
  outboxSpend(from: Date, to: Date): Promise<{ messages: number; costCentiPaise: number }>;

  storeInbound(data: { providerEventId: string; fromPhone: string; kind: string; payload: unknown }): Promise<{ id: string; duplicate: boolean }>;
  rejectInbound(data: { providerEventId: string; reason: string }): Promise<void>;
  claimInbound(id: string): Promise<{ id: string; fromPhone: string; payload: unknown } | null>;
  finishInbound(id: string, status: "PROCESSED" | "FAILED"): Promise<void>;
  pendingInbound(limit: number): Promise<string[]>;

  conversation(phone: string): Promise<ConversationRow | null>;
  saveConversation(phone: string, state: { step: string; language: string; data: Record<string, unknown>; invalidCount: number; humanTakeover: boolean; lastInboundAt: Date }, expectedVersion: number | null): Promise<void>;
  setTakeover(phone: string, on: boolean): Promise<void>;
  takeoverList(): Promise<ConversationRow[]>;

  recordConsent(data: { branchId: string; patientId: string | null; phone: string | null; kind: "ESSENTIAL_MESSAGES" | "MARKETING" | "DATA_PROCESSING"; granted: boolean; textVersion: string; source: string }, actorId: string): Promise<void>;
  latestConsent(phone: string, kind: "ESSENTIAL_MESSAGES" | "MARKETING" | "DATA_PROCESSING"): Promise<{ granted: boolean; textVersion: string; createdAt: Date } | null>;
  consentsForPatient(patientId: string): Promise<{ kind: string; granted: boolean; textVersion: string; source: string; createdAt: Date }[]>;
  optOut(phone: string, source: string): Promise<void>;
  optIn(phone: string): Promise<void>;
  isOptedOut(phone: string): Promise<boolean>;

  recordTest(phone: string, direction: "IN" | "OUT", body: Record<string, unknown>): Promise<void>;
  testMessages(phone: string, limit: number): Promise<{ id: string; direction: string; body: Record<string, unknown>; createdAt: Date }[]>;
  clearTest(phone: string): Promise<void>;

  createDocLink(data: { tokenHash: string; patientId: string; fileKey: string; fileName: string; requiresDob: boolean; expiresAt: Date }, actorId: string): Promise<void>;
  findDocLink(tokenHash: string): Promise<{ id: string; patientId: string; fileKey: string; fileName: string; requiresDob: boolean; attempts: number; expiresAt: Date } | null>;
  failDocLinkAttempt(id: string): Promise<number>;
  useDocLink(id: string): Promise<void>;
}
