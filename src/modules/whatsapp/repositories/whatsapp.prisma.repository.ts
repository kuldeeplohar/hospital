import type { TenantDbOrTx } from "@/shared/db/tenant";
import type { Prisma } from "@/generated/tenant/client";
import { toJson } from "@/modules/core/repositories/core.prisma.repository";
import { StaleVersionError } from "@/shared/errors";
import type { OutboxPayload, OutboxRecord } from "../domain/types";
import type { ConversationRow, NewOutbox, WhatsAppRepository } from "./whatsapp.repository";

const toOutbox = (r: Prisma.OutboxMessageGetPayload<object>): OutboxRecord => ({
  id: r.id, kind: r.kind, toPhone: r.toPhone, patientId: r.patientId, templateKey: r.templateKey, payload: r.payload as unknown as OutboxPayload,
  essential: r.essential, status: r.status, attempts: r.attempts, nextAttemptAt: r.nextAttemptAt, lastErrorCode: r.lastErrorCode,
  providerMessageId: r.providerMessageId, dedupeKey: r.dedupeKey, createdAt: r.createdAt, sentAt: r.sentAt,
});
const toConv = (r: Prisma.ConversationGetPayload<object>): ConversationRow => ({
  phone: r.phone, step: r.step, language: r.language, data: (r.data ?? {}) as Record<string, unknown>, invalidCount: r.invalidCount,
  humanTakeover: r.humanTakeover, lastInboundAt: r.lastInboundAt, version: r.version, updatedAt: r.updatedAt,
});

export class PrismaWhatsAppRepository implements WhatsAppRepository {
  constructor(private readonly db: TenantDbOrTx) {}

  async enqueue(d: NewOutbox) {
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      INSERT INTO "OutboxMessage" (id, "branchId", channel, kind, "toPhone", "patientId", "templateKey", payload, essential, status, attempts, "nextAttemptAt", "dedupeKey", "createdAt", "updatedAt")
      VALUES (gen_random_uuid(), ${d.branchId}::uuid, 'WHATSAPP', ${d.kind}, ${d.toPhone}, ${d.patientId}::uuid, ${d.templateKey}, ${JSON.stringify(d.payload)}::jsonb, ${d.essential}, 'PENDING', 0, now(), ${d.dedupeKey}, now(), now())
      ON CONFLICT ("dedupeKey") DO NOTHING RETURNING id::text`;
    return rows[0] ? { id: rows[0].id, duplicate: false } : { id: null, duplicate: true };
  }
  async claimDue(now: Date, limit: number, lockSeconds: number) {
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      UPDATE "OutboxMessage" SET status = 'SENDING', "lockedUntil" = ${new Date(now.getTime() + lockSeconds * 1000)}, attempts = attempts + 1, "updatedAt" = now()
      WHERE id IN (
        SELECT id FROM "OutboxMessage" WHERE status = 'PENDING' AND "nextAttemptAt" <= ${now}
        ORDER BY "nextAttemptAt" ASC LIMIT ${limit} FOR UPDATE SKIP LOCKED
      ) RETURNING id::text`;
    if (!rows.length) return [];
    return (await this.db.outboxMessage.findMany({ where: { id: { in: rows.map((r) => r.id) } } })).map(toOutbox);
  }
  async markSent(id: string, providerMessageId: string, at: Date, costCentiPaise?: number | null) {
    await this.db.outboxMessage.updateMany({ where: { id, status: "SENDING" }, data: { status: "SENT", providerMessageId, sentAt: at, lockedUntil: null, lastErrorCode: null, costCentiPaise: costCentiPaise ?? null } });
  }
  async markRetry(id: string, nextAttemptAt: Date, errorCode: string) {
    await this.db.outboxMessage.updateMany({ where: { id, status: "SENDING" }, data: { status: "PENDING", nextAttemptAt, lastErrorCode: errorCode, lockedUntil: null } });
  }
  async markFailed(id: string, errorCode: string) {
    await this.db.outboxMessage.updateMany({ where: { id, status: { in: ["SENDING", "PENDING"] } }, data: { status: "FAILED", lastErrorCode: errorCode, lockedUntil: null } });
  }
  async failStaleSending(now: Date) {
    const r = await this.db.outboxMessage.updateMany({ where: { status: "SENDING", lockedUntil: { lt: now } }, data: { status: "FAILED", lastErrorCode: "UNKNOWN_DELIVERY", lockedUntil: null } });
    return r.count;
  }
  async retry(id: string) {
    const r = await this.db.outboxMessage.updateMany({ where: { id, status: "FAILED" }, data: { status: "PENDING", nextAttemptAt: new Date(), attempts: 0, lastErrorCode: null } });
    return r.count === 1;
  }
  async findOutbox(id: string) {
    const r = await this.db.outboxMessage.findUnique({ where: { id } });
    return r ? toOutbox(r) : null;
  }
  async list({ status, limit }: { status?: OutboxRecord["status"]; limit: number }) {
    return (await this.db.outboxMessage.findMany({ where: status ? { status } : {}, orderBy: { createdAt: "desc" }, take: limit })).map(toOutbox);
  }

  async latestAccountProblem(codes: string[], since: Date) {
    const r = await this.db.outboxMessage.findFirst({ where: { lastErrorCode: { in: codes }, updatedAt: { gte: since }, status: { in: ["PENDING", "FAILED"] } }, orderBy: { updatedAt: "desc" }, select: { lastErrorCode: true, updatedAt: true } });
    return r?.lastErrorCode ? { code: r.lastErrorCode, at: r.updatedAt } : null;
  }
  async outboxSpend(from: Date, to: Date) {
    const r = await this.db.outboxMessage.aggregate({ where: { status: "SENT", sentAt: { gte: from, lt: to } }, _count: { _all: true }, _sum: { costCentiPaise: true } });
    return { messages: r._count._all, costCentiPaise: r._sum.costCentiPaise ?? 0 };
  }

  async storeInbound(d: { providerEventId: string; fromPhone: string; kind: string; payload: unknown }) {
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      INSERT INTO "InboundMessage" (id, "providerEventId", "fromPhone", kind, payload, status, "receivedAt")
      VALUES (gen_random_uuid(), ${d.providerEventId}, ${d.fromPhone}, ${d.kind}, ${JSON.stringify(d.payload)}::jsonb, 'RECEIVED', now())
      ON CONFLICT ("providerEventId") DO NOTHING RETURNING id::text`;
    if (rows[0]) return { id: rows[0].id, duplicate: false };
    const existing = await this.db.inboundMessage.findUnique({ where: { providerEventId: d.providerEventId }, select: { id: true } });
    return { id: existing!.id, duplicate: true };
  }
  async rejectInbound(d: { providerEventId: string; reason: string }) {
    await this.db.$executeRaw`
      INSERT INTO "InboundMessage" (id, "providerEventId", "fromPhone", kind, status, "rejectReason", "receivedAt")
      VALUES (gen_random_uuid(), ${d.providerEventId}, 'unknown', 'rejected', 'REJECTED', ${d.reason}, now())
      ON CONFLICT ("providerEventId") DO NOTHING`;
  }
  async claimInbound(id: string) {
    const rows = await this.db.$queryRaw<{ id: string; fromPhone: string; payload: unknown }[]>`
      UPDATE "InboundMessage" SET status = 'PROCESSING' WHERE id = ${id}::uuid AND status = 'RECEIVED'
      RETURNING id::text, "fromPhone", payload`;
    return rows[0] ?? null;
  }
  async finishInbound(id: string, status: "PROCESSED" | "FAILED") {
    // The message text is removed after processing; only metadata is kept.
    await this.db.$executeRaw`UPDATE "InboundMessage" SET status = ${status}, "processedAt" = now(), payload = NULL WHERE id = ${id}::uuid`;
  }
  async pendingInbound(limit: number) {
    return (await this.db.inboundMessage.findMany({ where: { status: "RECEIVED" }, orderBy: { receivedAt: "asc" }, take: limit, select: { id: true } })).map((r) => r.id);
  }

  async conversation(phone: string) {
    const r = await this.db.conversation.findUnique({ where: { phone } });
    return r ? toConv(r) : null;
  }
  async saveConversation(phone: string, s: { step: string; language: string; data: Record<string, unknown>; invalidCount: number; humanTakeover: boolean; lastInboundAt: Date }, expectedVersion: number | null) {
    const data = { step: s.step, language: s.language, data: toJson(s.data) ?? {}, invalidCount: s.invalidCount, humanTakeover: s.humanTakeover, lastInboundAt: s.lastInboundAt };
    if (expectedVersion === null) {
      await this.db.conversation.create({ data: { phone, ...data } });
      return;
    }
    const res = await this.db.conversation.updateMany({ where: { phone, version: expectedVersion }, data: { ...data, version: { increment: 1 } } });
    if (res.count === 0) throw new StaleVersionError();
  }
  async setTakeover(phone: string, on: boolean) {
    await this.db.conversation.updateMany({ where: { phone }, data: { humanTakeover: on, ...(on ? {} : { step: "MENU" }), version: { increment: 1 } } });
  }
  async takeoverList() {
    return (await this.db.conversation.findMany({ where: { humanTakeover: true }, orderBy: { updatedAt: "desc" }, take: 50 })).map(toConv);
  }

  async recordConsent(d: Parameters<WhatsAppRepository["recordConsent"]>[0], actorId: string) {
    await this.db.consent.create({ data: { ...d, createdBy: actorId } });
  }
  async latestConsent(phone: string, kind: "ESSENTIAL_MESSAGES" | "MARKETING" | "DATA_PROCESSING") {
    const r = await this.db.consent.findFirst({ where: { phone, kind }, orderBy: { createdAt: "desc" }, select: { granted: true, textVersion: true, createdAt: true } });
    return r;
  }
  async consentsForPatient(patientId: string) {
    return this.db.consent.findMany({ where: { patientId }, orderBy: { createdAt: "desc" }, select: { kind: true, granted: true, textVersion: true, source: true, createdAt: true }, take: 50 });
  }
  async optOut(phone: string, source: string) {
    await this.db.messageOptOut.upsert({ where: { phone }, create: { phone, source }, update: { source } });
  }
  async optIn(phone: string) {
    await this.db.messageOptOut.deleteMany({ where: { phone } });
  }
  async isOptedOut(phone: string) {
    return !!(await this.db.messageOptOut.findUnique({ where: { phone } }));
  }

  async recordTest(phone: string, direction: "IN" | "OUT", body: Record<string, unknown>) {
    await this.db.whatsAppTestMessage.create({ data: { phone, direction, body: toJson(body) ?? {} } });
  }
  async testMessages(phone: string, limit: number) {
    const rows = await this.db.whatsAppTestMessage.findMany({ where: { phone }, orderBy: { createdAt: "asc" }, take: limit });
    return rows.map((r) => ({ id: r.id, direction: r.direction, body: r.body as Record<string, unknown>, createdAt: r.createdAt }));
  }
  async clearTest(phone: string) {
    await this.db.whatsAppTestMessage.deleteMany({ where: { phone } });
  }

  async createDocLink(d: Parameters<WhatsAppRepository["createDocLink"]>[0], actorId: string) {
    await this.db.documentLink.create({ data: { ...d, createdBy: actorId } });
  }
  async findDocLink(tokenHash: string) {
    return this.db.documentLink.findUnique({ where: { tokenHash }, select: { id: true, patientId: true, fileKey: true, fileName: true, requiresDob: true, attempts: true, expiresAt: true } });
  }
  async failDocLinkAttempt(id: string) {
    const r = await this.db.documentLink.update({ where: { id }, data: { attempts: { increment: 1 } }, select: { attempts: true } });
    return r.attempts;
  }
  async useDocLink(id: string) {
    await this.db.documentLink.update({ where: { id }, data: { usedAt: new Date() } });
  }
}
