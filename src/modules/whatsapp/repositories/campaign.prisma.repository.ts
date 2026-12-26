import type { Prisma } from "@/generated/tenant/client";
import type { TenantDbOrTx } from "@/shared/db/tenant";
import { StaleVersionError } from "@/shared/errors";
import type { AudienceFilter, BatchRow, CampaignRepository, CampaignRow, NewCampaign } from "./campaign.repository";

const toCampaign = (r: Prisma.WhatsAppCampaignGetPayload<object>): CampaignRow => ({
  id: r.id, branchId: r.branchId, name: r.name, providerTemplateId: r.providerTemplateId, templateName: r.templateName,
  templateLanguage: r.templateLanguage, templateCategory: r.templateCategory, templateBody: r.templateBody,
  bodyParams: Array.isArray(r.bodyParams) ? (r.bodyParams as unknown[]).map(String) : [],
  audience: { lastVisitMonths: Number((r.audience as { lastVisitMonths?: unknown })?.lastVisitMonths ?? 0) || 0, branchId: ((r.audience as { branchId?: unknown })?.branchId as string | null) ?? null },
  status: r.status, scheduledAt: r.scheduledAt, recipientCount: r.recipientCount, skippedCount: r.skippedCount,
  queuedCount: r.queuedCount, unqueuedCount: r.unqueuedCount, costCentiPaise: r.costCentiPaise, startedAt: r.startedAt,
  finishedAt: r.finishedAt, createdBy: r.createdBy, createdAt: r.createdAt, version: r.version,
});
const toBatch = (r: Prisma.WhatsAppCampaignBatchGetPayload<object>): BatchRow => ({
  id: r.id, campaignId: r.campaignId, batchNo: r.batchNo, status: r.status, contactCount: r.contactCount, queued: r.queued,
  unqueued: r.unqueued, costCentiPaise: r.costCentiPaise, providerRef: r.providerRef, errorCode: r.errorCode, attempts: r.attempts, sentAt: r.sentAt,
});

export class PrismaCampaignRepository implements CampaignRepository {
  constructor(private readonly db: TenantDbOrTx) {}

  private audienceSql(f: AudienceFilter, limit: number | null, countOnly: boolean) {
    const since = f.visitedSince;
    const branch = f.branchId;
    if (countOnly) {
      return this.db.$queryRaw<{ n: bigint }[]>`
        WITH latest AS (
          SELECT DISTINCT ON (phone) phone, granted FROM "Consent"
          WHERE kind = 'MARKETING' AND phone IS NOT NULL ORDER BY phone, "createdAt" DESC
        )
        SELECT count(DISTINCT p.phone) AS n FROM "Patient" p JOIN latest l ON l.phone = p.phone AND l.granted
        WHERE p."mergedIntoId" IS NULL AND p.phone ~ '^\\+[1-9][0-9]{7,14}$'
          AND NOT EXISTS (SELECT 1 FROM "MessageOptOut" o WHERE o.phone = p.phone)
          AND (${branch}::uuid IS NULL OR p."branchId" = ${branch}::uuid)
          AND (${since}::date IS NULL OR EXISTS (SELECT 1 FROM "Encounter" e WHERE e."patientId" = p.id AND e."businessDate" >= ${since}::date))`;
    }
    return this.db.$queryRaw<{ patientId: string; phone: string }[]>`
      WITH latest AS (
        SELECT DISTINCT ON (phone) phone, granted FROM "Consent"
        WHERE kind = 'MARKETING' AND phone IS NOT NULL ORDER BY phone, "createdAt" DESC
      )
      SELECT DISTINCT ON (p.phone) p.id::text AS "patientId", p.phone FROM "Patient" p JOIN latest l ON l.phone = p.phone AND l.granted
      WHERE p."mergedIntoId" IS NULL AND p.phone ~ '^\\+[1-9][0-9]{7,14}$'
        AND NOT EXISTS (SELECT 1 FROM "MessageOptOut" o WHERE o.phone = p.phone)
        AND (${branch}::uuid IS NULL OR p."branchId" = ${branch}::uuid)
        AND (${since}::date IS NULL OR EXISTS (SELECT 1 FROM "Encounter" e WHERE e."patientId" = p.id AND e."businessDate" >= ${since}::date))
      ORDER BY p.phone, p."createdAt" LIMIT ${limit ?? 100000}`;
  }

  async audience(f: AudienceFilter, limit: number) {
    return (await this.audienceSql(f, limit, false)) as { patientId: string; phone: string }[];
  }
  async audienceCount(f: AudienceFilter) {
    const r = (await this.audienceSql(f, null, true)) as { n: bigint }[];
    return Number(r[0]?.n ?? 0);
  }
  async stillAllowed(phones: string[]) {
    if (!phones.length) return new Set<string>();
    const rows = await this.db.$queryRaw<{ phone: string }[]>`
      WITH latest AS (
        SELECT DISTINCT ON (phone) phone, granted FROM "Consent"
        WHERE kind = 'MARKETING' AND phone = ANY(${phones}::text[]) ORDER BY phone, "createdAt" DESC
      )
      SELECT l.phone FROM latest l WHERE l.granted AND NOT EXISTS (SELECT 1 FROM "MessageOptOut" o WHERE o.phone = l.phone)`;
    return new Set(rows.map((r) => r.phone));
  }

  async create(d: NewCampaign, actorId: string) {
    return toCampaign(await this.db.whatsAppCampaign.create({
      data: {
        branchId: d.branchId, name: d.name, providerTemplateId: d.providerTemplateId, templateName: d.templateName, templateLanguage: d.templateLanguage,
        templateCategory: d.templateCategory, templateBody: d.templateBody, bodyParams: d.bodyParams, audience: d.audience, scheduledAt: d.scheduledAt, createdBy: actorId,
      },
    }));
  }
  async find(id: string) {
    const r = await this.db.whatsAppCampaign.findUnique({ where: { id } });
    return r ? toCampaign(r) : null;
  }
  async list(limit: number) {
    return (await this.db.whatsAppCampaign.findMany({ orderBy: { createdAt: "desc" }, take: limit })).map(toCampaign);
  }
  async batches(campaignId: string) {
    return (await this.db.whatsAppCampaignBatch.findMany({ where: { campaignId }, orderBy: { batchNo: "asc" } })).map(toBatch);
  }
  async findBatch(id: string) {
    const r = await this.db.whatsAppCampaignBatch.findUnique({ where: { id } });
    return r ? toBatch(r) : null;
  }

  async queue(id: string, version: number, recipients: { patientId: string; phone: string }[], batchSize: number, scheduledAt: Date | null) {
    const upd = await this.db.whatsAppCampaign.updateMany({
      where: { id, version, status: "DRAFT" },
      data: { status: "QUEUED", scheduledAt, recipientCount: recipients.length, version: { increment: 1 } },
    });
    if (upd.count !== 1) throw new StaleVersionError();
    const rows = recipients.map((r, i) => ({ campaignId: id, patientId: r.patientId, phone: r.phone, batchNo: Math.floor(i / batchSize) + 1 }));
    for (let i = 0; i < rows.length; i += 1000) await this.db.whatsAppCampaignRecipient.createMany({ data: rows.slice(i, i + 1000) });
    const batches: { campaignId: string; batchNo: number; contactCount: number; nextAttemptAt: Date }[] = [];
    for (let b = 0; b * batchSize < rows.length; b++) {
      batches.push({ campaignId: id, batchNo: b + 1, contactCount: Math.min(batchSize, rows.length - b * batchSize), nextAttemptAt: scheduledAt ?? new Date() });
    }
    if (batches.length) await this.db.whatsAppCampaignBatch.createMany({ data: batches });
  }

  async cancel(id: string, now: Date) {
    const r = await this.db.whatsAppCampaign.updateMany({ where: { id, status: { in: ["DRAFT", "QUEUED", "SENDING"] } }, data: { status: "CANCELLED", cancelledAt: now, version: { increment: 1 } } });
    if (r.count !== 1) return false;
    await this.db.whatsAppCampaignBatch.updateMany({ where: { campaignId: id, status: "PENDING" }, data: { status: "SKIPPED", errorCode: "CANCELLED" } });
    return true;
  }

  async failStaleBatches(now: Date) {
    const r = await this.db.whatsAppCampaignBatch.updateMany({ where: { status: "SENDING", lockedUntil: { lt: now } }, data: { status: "UNCERTAIN", errorCode: "UNKNOWN_DELIVERY", lockedUntil: null } });
    return r.count;
  }

  async claimDueBatches(now: Date, limit: number, lockSeconds: number) {
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      UPDATE "WhatsAppCampaignBatch" SET status = 'SENDING', "lockedUntil" = ${new Date(now.getTime() + lockSeconds * 1000)}, attempts = attempts + 1, "updatedAt" = now()
      WHERE id IN (
        SELECT b.id FROM "WhatsAppCampaignBatch" b JOIN "WhatsAppCampaign" c ON c.id = b."campaignId"
        WHERE b.status = 'PENDING' AND b."nextAttemptAt" <= ${now} AND c.status IN ('QUEUED', 'SENDING')
          AND (c."scheduledAt" IS NULL OR c."scheduledAt" <= ${now})
        ORDER BY c."createdAt" ASC, b."batchNo" ASC LIMIT ${limit} FOR UPDATE OF b SKIP LOCKED
      ) RETURNING id::text`;
    if (!rows.length) return [];
    return (await this.db.whatsAppCampaignBatch.findMany({ where: { id: { in: rows.map((r) => r.id) } }, orderBy: { batchNo: "asc" } })).map(toBatch);
  }

  async batchRecipients(campaignId: string, batchNo: number) {
    return this.db.whatsAppCampaignRecipient.findMany({ where: { campaignId, batchNo, status: "PENDING" }, select: { id: true, phone: true }, orderBy: { phone: "asc" } });
  }
  async markRecipients(ids: string[], status: "SUBMITTED" | "SKIPPED") {
    if (ids.length) await this.db.whatsAppCampaignRecipient.updateMany({ where: { id: { in: ids } }, data: { status } });
  }

  async finishBatch(id: string, d: Parameters<CampaignRepository["finishBatch"]>[1]) {
    await this.db.whatsAppCampaignBatch.updateMany({
      where: { id, status: "SENDING" },
      data: {
        status: d.status, lockedUntil: null,
        ...(d.queued !== undefined ? { queued: d.queued } : {}),
        ...(d.unqueued !== undefined ? { unqueued: d.unqueued } : {}),
        ...(d.costCentiPaise !== undefined ? { costCentiPaise: d.costCentiPaise } : {}),
        ...(d.providerRef !== undefined ? { providerRef: d.providerRef } : {}),
        ...(d.errorCode !== undefined ? { errorCode: d.errorCode } : {}),
        ...(d.nextAttemptAt ? { nextAttemptAt: d.nextAttemptAt } : {}),
        ...(d.sentAt !== undefined ? { sentAt: d.sentAt } : {}),
      },
    });
  }

  async retryBatch(id: string) {
    const r = await this.db.whatsAppCampaignBatch.updateMany({ where: { id, status: { in: ["FAILED", "UNCERTAIN"] }, campaign: { status: { in: ["QUEUED", "SENDING", "DONE"] } } }, data: { status: "PENDING", attempts: 0, nextAttemptAt: new Date(), errorCode: null } });
    if (r.count !== 1) return false;
    const b = await this.db.whatsAppCampaignBatch.findUnique({ where: { id }, select: { campaignId: true } });
    if (b) await this.db.whatsAppCampaign.updateMany({ where: { id: b.campaignId, status: "DONE" }, data: { status: "SENDING", finishedAt: null } });
    return true;
  }

  async refreshTotals(campaignId: string, now: Date) {
    const [agg, skipped, open, sent] = await Promise.all([
      this.db.whatsAppCampaignBatch.aggregate({ where: { campaignId, status: "SENT" }, _sum: { queued: true, unqueued: true, costCentiPaise: true } }),
      this.db.whatsAppCampaignRecipient.count({ where: { campaignId, status: "SKIPPED" } }),
      this.db.whatsAppCampaignBatch.count({ where: { campaignId, status: { in: ["PENDING", "SENDING"] } } }),
      this.db.whatsAppCampaignBatch.count({ where: { campaignId, status: { not: "PENDING" } } }),
    ]);
    const totals = { queuedCount: agg._sum.queued ?? 0, unqueuedCount: agg._sum.unqueued ?? 0, costCentiPaise: agg._sum.costCentiPaise ?? 0, skippedCount: skipped };
    await this.db.whatsAppCampaign.updateMany({ where: { id: campaignId }, data: totals });
    if (sent > 0) await this.db.whatsAppCampaign.updateMany({ where: { id: campaignId, status: "QUEUED" }, data: { status: "SENDING", startedAt: now } });
    if (open === 0) await this.db.whatsAppCampaign.updateMany({ where: { id: campaignId, status: { in: ["QUEUED", "SENDING"] } }, data: { status: "DONE", finishedAt: now } });
  }

  async spend(from: Date, to: Date) {
    const r = await this.db.whatsAppCampaignBatch.aggregate({ where: { status: "SENT", sentAt: { gte: from, lt: to } }, _sum: { queued: true, costCentiPaise: true } });
    return { messages: r._sum.queued ?? 0, costCentiPaise: r._sum.costCentiPaise ?? 0 };
  }
  async lastUnitPrice() {
    const b = await this.db.whatsAppCampaignBatch.findFirst({ where: { status: "SENT", costCentiPaise: { not: null }, queued: { gt: 0 } }, orderBy: { sentAt: "desc" }, select: { costCentiPaise: true, queued: true } });
    if (b?.costCentiPaise != null && b.queued) return Math.round(b.costCentiPaise / b.queued);
    const o = await this.db.outboxMessage.findFirst({ where: { status: "SENT", costCentiPaise: { not: null } }, orderBy: { sentAt: "desc" }, select: { costCentiPaise: true } });
    return o?.costCentiPaise ?? null;
  }
}
