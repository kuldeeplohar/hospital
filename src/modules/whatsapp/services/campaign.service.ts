import { cleanParam } from "@/integrations/whatsapp/panel-mapping";
import type { ProviderTemplate, WhatsAppProvider } from "@/integrations/whatsapp/provider";
import { sameBranchOrNotFound, type Actor } from "@/modules/core/domain/types";
import type { CoreRepositories } from "@/modules/core/repositories/core.repository";
import { addDays, istDate } from "@/shared/dates";
import { BlockedError, NotFoundError, type AcknowledgedWarning } from "@/shared/errors";
import type { UnitOfWork } from "@/shared/uow";
import { reasonsText, requireAcknowledged } from "@/shared/warnings";
import { MAX_SEND_ATTEMPTS, nextAttemptDelayMs } from "../domain/types";
import type { AudienceFilter, CampaignRepository, CampaignRow } from "../repositories/campaign.repository";

type Repos = Pick<CoreRepositories, "audit"> & { campaigns: CampaignRepository };

export const CAMPAIGN_BATCH_SIZE = 100;
export const CAMPAIGN_MAX_RECIPIENTS = 10_000;
export const LAST_VISIT_OPTIONS = [0, 3, 6, 12, 24] as const;

export interface CampaignInput {
  name: string;
  templateId: string;
  bodyParams: string[];
  lastVisitMonths: number;
  branchId: string | null;
  scheduledAt: Date | null;
}

export interface ProcessResult {
  sent: number;
  failed: number;
  uncertain: number;
  retried: number;
  skipped: number;
}

/**
 * WhatsApp campaigns (health camps, clinic notices): one approved template to
 * every patient whose latest marketing consent is "yes" and who has not sent
 * STOP. Consent is checked when the list is made and again just before each
 * batch leaves. Batches of up to 100 numbers go in one provider request; a
 * batch whose result is unknown is never resent without staff confirming.
 */
export class CampaignService {
  constructor(
    private readonly repos: Repos,
    private readonly uow: UnitOfWork<Repos>,
  ) {}

  private filter(c: { lastVisitMonths: number; branchId: string | null }, now: Date): AudienceFilter {
    return { branchId: c.branchId, visitedSince: c.lastVisitMonths > 0 ? addDays(istDate(now), -Math.round(c.lastVisitMonths * 30.44)) : null };
  }

  /** Branch-scoped staff can only reach their own branch's patients. */
  private branchFor(actor: Actor, wanted: string | null) {
    return actor.branchScoped ? actor.branchId : wanted;
  }

  audienceCount(actor: Actor, lastVisitMonths: number, branchId: string | null, now = new Date()) {
    return this.repos.campaigns.audienceCount(this.filter({ lastVisitMonths, branchId: this.branchFor(actor, branchId) }, now));
  }

  list(limit = 50) {
    return this.repos.campaigns.list(limit);
  }

  async get(actor: Actor, id: string) {
    const c = await this.repos.campaigns.find(id);
    if (!c) throw new NotFoundError("campaign");
    if (c.branchId) sameBranchOrNotFound(actor, c.branchId, "campaign");
    return { campaign: c, batches: await this.repos.campaigns.batches(id) };
  }

  /** Values for the template, checked against the provider's own copy of it. */
  static problems(template: ProviderTemplate | undefined, bodyParams: string[]): { code: string; message: string; field?: string } | null {
    if (!template) return { code: "TEMPLATE_NOT_FOUND", message: "v.whatsapp.panelTemplateMissing", field: "templateId" };
    if (template.category.toUpperCase() === "AUTHENTICATION") return { code: "AUTH_TEMPLATE", message: "v.whatsapp.authTemplate", field: "templateId" };
    if (template.hasCards) return { code: "CARDS_UNSUPPORTED", message: "v.whatsapp.cardsUnsupported", field: "templateId" };
    if (bodyParams.length !== template.placeholders || bodyParams.some((p) => !cleanParam(p))) return { code: "PARAMS", message: "v.whatsapp.paramCount", field: "bodyParams" };
    return null;
  }

  async create(actor: Actor, input: CampaignInput, template: ProviderTemplate | undefined) {
    const p = CampaignService.problems(template, input.bodyParams);
    if (p) throw new BlockedError(p.code, p.message, p.field);
    if (!(LAST_VISIT_OPTIONS as readonly number[]).includes(input.lastVisitMonths)) throw new BlockedError("AUDIENCE", "v.whatsapp.audience", "lastVisitMonths");
    const branchId = this.branchFor(actor, input.branchId);
    const t = template!;
    return this.uow.run(async (r) => {
      const c = await r.campaigns.create({
        branchId, name: input.name.trim(), providerTemplateId: t.id, templateName: t.name, templateLanguage: t.language, templateCategory: t.category,
        templateBody: t.body, bodyParams: input.bodyParams.map(cleanParam), audience: { lastVisitMonths: input.lastVisitMonths, branchId }, scheduledAt: input.scheduledAt,
      }, actor.id);
      await r.audit.append(actor, { action: "whatsapp.campaign.create", entity: "WhatsAppCampaign", entityId: c.id, after: { name: c.name, template: t.name, audience: c.audience } });
      return c;
    });
  }

  /** Makes the recipient list and queues it. Staff confirm the count (and the estimated cost) first. */
  async start(actor: Actor, id: string, version: number, acknowledged: AcknowledgedWarning[] = [], unitPriceCentiPaise: number | null = null, now = new Date()) {
    const { campaign } = await this.get(actor, id);
    if (campaign.status !== "DRAFT") throw new BlockedError("NOT_DRAFT", "v.whatsapp.notDraft");
    if (campaign.scheduledAt && campaign.scheduledAt.getTime() < now.getTime() - 60_000) throw new BlockedError("SCHEDULE_PAST", "v.whatsapp.schedulePast", "scheduledAt");
    const recipients = await this.repos.campaigns.audience(this.filter(campaign.audience, now), CAMPAIGN_MAX_RECIPIENTS + 1);
    if (recipients.length === 0) throw new BlockedError("NO_RECIPIENTS", "v.whatsapp.noRecipients");
    if (recipients.length > CAMPAIGN_MAX_RECIPIENTS) throw new BlockedError("TOO_MANY", "v.whatsapp.tooManyRecipients", undefined, { max: CAMPAIGN_MAX_RECIPIENTS });
    const estimate = unitPriceCentiPaise !== null ? Math.round((unitPriceCentiPaise * recipients.length) / 100) : null;
    const acks = requireAcknowledged(
      [{ code: "CAMPAIGN_CONFIRM", message: estimate !== null ? "w.whatsapp.campaignConfirmCost" : "w.whatsapp.campaignConfirm", params: { count: recipients.length, ...(estimate !== null ? { paise: estimate } : {}) } }],
      acknowledged,
    );
    await this.uow.run(async (r) => {
      await r.campaigns.queue(id, version, recipients, CAMPAIGN_BATCH_SIZE, campaign.scheduledAt);
      await r.audit.append(actor, { action: "whatsapp.campaign.start", entity: "WhatsAppCampaign", entityId: id, after: { recipients: recipients.length }, reason: reasonsText(acks) });
    });
    return { recipients: recipients.length };
  }

  async cancel(actor: Actor, id: string, now = new Date()) {
    await this.get(actor, id);
    const ok = await this.uow.run(async (r) => {
      const done = await r.campaigns.cancel(id, now);
      if (done) await r.audit.append(actor, { action: "whatsapp.campaign.cancel", entity: "WhatsAppCampaign", entityId: id });
      return done;
    });
    if (!ok) throw new BlockedError("NOT_CANCELLABLE", "v.whatsapp.notCancellable");
  }

  /** A failed batch may be sent again; one whose result is unknown needs staff to have checked the panel report. */
  async retryBatch(actor: Actor, batchId: string, acknowledged: AcknowledgedWarning[] = []) {
    const b = await this.repos.campaigns.findBatch(batchId);
    if (!b) throw new NotFoundError("batch");
    await this.get(actor, b.campaignId);
    const acks = b.status === "UNCERTAIN" ? requireAcknowledged([{ code: "MAYBE_ALREADY_SENT", message: "w.whatsapp.maybeSent" }], acknowledged) : [];
    const ok = await this.uow.run(async (r) => {
      const done = await r.campaigns.retryBatch(batchId);
      if (done) await r.audit.append(actor, { action: "whatsapp.campaign.retry", entity: "WhatsAppCampaign", entityId: b.campaignId, after: { batch: b.batchNo }, reason: reasonsText(acks) });
      return done;
    });
    if (!ok) throw new BlockedError("NOT_RETRYABLE", "v.whatsapp.notRetryable");
  }

  /** Worker pass: sends due batches. Safe in several workers at once (SKIP LOCKED). */
  async processDue(provider: WhatsAppProvider | null, now = new Date(), maxBatches = 5): Promise<ProcessResult> {
    const result: ProcessResult = { sent: 0, failed: 0, uncertain: 0, retried: 0, skipped: 0 };
    const touched = new Set<string>();
    for (const id of await this.staleCampaigns(now)) touched.add(id);
    if (!provider?.sendBroadcast || !provider.capabilities().broadcast) {
      for (const id of touched) await this.repos.campaigns.refreshTotals(id, now);
      return result;
    }
    const batches = await this.repos.campaigns.claimDueBatches(now, maxBatches, 300);
    for (const b of batches) {
      touched.add(b.campaignId);
      const campaign = await this.repos.campaigns.find(b.campaignId);
      if (!campaign || campaign.status === "CANCELLED") {
        await this.repos.campaigns.finishBatch(b.id, { status: "SKIPPED", errorCode: "CANCELLED" });
        result.skipped++;
        continue;
      }
      const recipients = await this.repos.campaigns.batchRecipients(b.campaignId, b.batchNo);
      const allowed = await this.repos.campaigns.stillAllowed(recipients.map((x) => x.phone));
      const go = recipients.filter((x) => allowed.has(x.phone));
      const drop = recipients.filter((x) => !allowed.has(x.phone));
      await this.repos.campaigns.markRecipients(drop.map((x) => x.id), "SKIPPED");
      if (go.length === 0) {
        await this.repos.campaigns.finishBatch(b.id, { status: "SKIPPED", errorCode: "NO_CONSENT" });
        result.skipped++;
        continue;
      }
      let res;
      try {
        res = await provider.sendBroadcast({ contacts: go.map((x) => x.phone), templateId: campaign.providerTemplateId, bodyParams: campaign.bodyParams, label: `setu-campaign-${campaign.id.slice(0, 8)}` });
      } catch {
        res = { ok: false as const, retryable: false, uncertain: true, errorCode: "SEND_UNCERTAIN" };
      }
      if (res.ok) {
        await this.repos.campaigns.markRecipients(go.map((x) => x.id), "SUBMITTED");
        await this.repos.campaigns.finishBatch(b.id, { status: "SENT", queued: res.queued, unqueued: res.unqueued, costCentiPaise: res.costCentiPaise, providerRef: res.providerRef, errorCode: null, sentAt: new Date() });
        result.sent++;
      } else if (res.uncertain) {
        await this.repos.campaigns.finishBatch(b.id, { status: "UNCERTAIN", errorCode: res.errorCode });
        result.uncertain++;
      } else if (res.retryable && b.attempts < MAX_SEND_ATTEMPTS) {
        await this.repos.campaigns.finishBatch(b.id, { status: "PENDING", errorCode: res.errorCode, nextAttemptAt: new Date(now.getTime() + nextAttemptDelayMs(b.attempts)) });
        result.retried++;
      } else {
        await this.repos.campaigns.finishBatch(b.id, { status: "FAILED", errorCode: res.errorCode });
        result.failed++;
      }
    }
    for (const id of touched) await this.repos.campaigns.refreshTotals(id, now);
    return result;
  }

  private async staleCampaigns(now: Date): Promise<string[]> {
    const n = await this.repos.campaigns.failStaleBatches(now);
    if (!n) return [];
    return (await this.repos.campaigns.list(200)).filter((c) => c.status === "SENDING" || c.status === "QUEUED").map((c) => c.id);
  }

  spend(from: Date, to: Date) {
    return this.repos.campaigns.spend(from, to);
  }
  lastUnitPrice() {
    return this.repos.campaigns.lastUnitPrice();
  }
}

export type { CampaignRow };
