export type CampaignStatus = "DRAFT" | "QUEUED" | "SENDING" | "DONE" | "CANCELLED";
export type BatchStatus = "PENDING" | "SENDING" | "SENT" | "FAILED" | "UNCERTAIN" | "SKIPPED";

export interface AudienceFilter {
  /** Only patients seen on or after this IST date (null: everyone who agreed). */
  visitedSince: string | null;
  branchId: string | null;
}

export interface CampaignRow {
  id: string;
  branchId: string | null;
  name: string;
  providerTemplateId: string;
  templateName: string;
  templateLanguage: string;
  templateCategory: string;
  templateBody: string;
  bodyParams: string[];
  audience: { lastVisitMonths: number; branchId: string | null };
  status: CampaignStatus;
  scheduledAt: Date | null;
  recipientCount: number;
  skippedCount: number;
  queuedCount: number;
  unqueuedCount: number;
  costCentiPaise: number;
  startedAt: Date | null;
  finishedAt: Date | null;
  createdBy: string;
  createdAt: Date;
  version: number;
}

export interface BatchRow {
  id: string;
  campaignId: string;
  batchNo: number;
  status: BatchStatus;
  contactCount: number;
  queued: number | null;
  unqueued: number | null;
  costCentiPaise: number | null;
  providerRef: string | null;
  errorCode: string | null;
  attempts: number;
  sentAt: Date | null;
}

export interface NewCampaign {
  branchId: string | null;
  name: string;
  providerTemplateId: string;
  templateName: string;
  templateLanguage: string;
  templateCategory: string;
  templateBody: string;
  bodyParams: string[];
  audience: { lastVisitMonths: number; branchId: string | null };
  scheduledAt: Date | null;
}

export interface CampaignRepository {
  /** Patients whose latest marketing consent is "yes", who have not sent STOP, one row per number. */
  audience(filter: AudienceFilter, limit: number): Promise<{ patientId: string; phone: string }[]>;
  audienceCount(filter: AudienceFilter): Promise<number>;
  /** Of these numbers, the ones that may still receive campaigns right now. */
  stillAllowed(phones: string[]): Promise<Set<string>>;

  create(data: NewCampaign, actorId: string): Promise<CampaignRow>;
  find(id: string): Promise<CampaignRow | null>;
  list(limit: number): Promise<CampaignRow[]>;
  batches(campaignId: string): Promise<BatchRow[]>;
  findBatch(id: string): Promise<BatchRow | null>;

  /** DRAFT -> QUEUED with its recipients split into batches. Throws StaleVersionError if changed meanwhile. */
  queue(id: string, version: number, recipients: { patientId: string; phone: string }[], batchSize: number, scheduledAt: Date | null): Promise<void>;
  cancel(id: string, now: Date): Promise<boolean>;

  failStaleBatches(now: Date): Promise<number>;
  claimDueBatches(now: Date, limit: number, lockSeconds: number): Promise<BatchRow[]>;
  batchRecipients(campaignId: string, batchNo: number): Promise<{ id: string; phone: string }[]>;
  markRecipients(ids: string[], status: "SUBMITTED" | "SKIPPED"): Promise<void>;
  finishBatch(id: string, data: { status: BatchStatus; queued?: number | null; unqueued?: number | null; costCentiPaise?: number | null; providerRef?: string | null; errorCode?: string | null; nextAttemptAt?: Date; sentAt?: Date | null }): Promise<void>;
  retryBatch(id: string): Promise<boolean>;
  /** Recomputes totals; marks the campaign SENDING or DONE as its batches finish. */
  refreshTotals(campaignId: string, now: Date): Promise<void>;

  spend(from: Date, to: Date): Promise<{ messages: number; costCentiPaise: number }>;
  /** Last known price of one queued message, in 1/100 paise. */
  lastUnitPrice(): Promise<number | null>;
}
