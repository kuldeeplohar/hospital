import type { SendResult, WhatsAppProvider } from "@/integrations/whatsapp/provider";
import { mappedKeys } from "@/integrations/whatsapp/panel-mapping";
import { renderTemplate, templateProblems, TEMPLATES, type TemplateKey } from "@/integrations/whatsapp/templates";
import type { Actor } from "@/modules/core/domain/types";
import type { CoreRepositories } from "@/modules/core/repositories/core.repository";
import { limits } from "@/shared/config/limits";
import { BlockedError, type AcknowledgedWarning } from "@/shared/errors";
import { reasonsText, requireAcknowledged } from "@/shared/warnings";
import type { UnitOfWork } from "@/shared/uow";
import { MAX_SEND_ATTEMPTS, nextAttemptDelayMs, type OutboxRecord, type WhatsAppSettings } from "../domain/types";
import type { WhatsAppRepository } from "../repositories/whatsapp.repository";

type Repos = Pick<CoreRepositories, "audit"> & { whatsapp: WhatsAppRepository };

export interface RelayResult {
  sent: number;
  retried: number;
  failed: number;
  cancelled: number;
}

const E164 = /^\+[1-9]\d{7,14}$/;

/** Codes meaning the message may already have reached the patient. */
export const UNCERTAIN_CODES = ["SEND_UNCERTAIN", "UNKNOWN_DELIVERY"];
/** Provider-account problems shown as a banner, with what staff should do. */
export const ACCOUNT_PROBLEM_CODES = ["INSUFFICIENT_BALANCE", "PANEL_ACCOUNT_INACTIVE", "PANEL_LOGIN_FAILED", "PANEL_AUTH_FAILED", "PANEL_SENDER_NOT_CONFIGURED", "PANEL_ACCOUNT_NOT_FOUND"];

/**
 * The outbox: messages are saved in the same transaction as the appointment,
 * bill or prescription, then sent by the worker. Temporary errors are retried
 * with backoff; a message is never sent twice. If WhatsApp is down, OPD and
 * billing keep working because nothing waits for the provider.
 */
export class MessagingService {
  constructor(
    private readonly repos: Repos,
    private readonly uow: UnitOfWork<Repos>,
    private readonly getSettings: () => Promise<WhatsAppSettings>,
  ) {}

  /** Inside the caller's transaction. */
  async enqueueTemplate(tx: unknown, m: { branchId: string | null; kind: string; toPhone: string | null; patientId: string | null; template: TemplateKey; language: "en" | "hi"; variables: string[]; dedupeKey: string; document?: { url: string; fileName: string } }) {
    if (!m.toPhone || !E164.test(m.toPhone)) return { id: null, skipped: "NO_VALID_NUMBER" as const };
    const r = tx as Repos;
    const essential = TEMPLATES[m.template].essential;
    const payload = m.document
      ? ({ type: "document", url: m.document.url, fileName: m.document.fileName, template: m.template, language: m.language, variables: m.variables } as const)
      : ({ type: "template", template: m.template, language: m.language, variables: m.variables } as const);
    const res = await r.whatsapp.enqueue({ branchId: m.branchId, kind: m.kind, toPhone: m.toPhone, patientId: m.patientId, templateKey: m.template, payload, essential, dedupeKey: m.dedupeKey });
    return { id: res.id, skipped: res.duplicate ? ("DUPLICATE" as const) : null };
  }

  /** Free-form reply (bot or staff). Valid only inside the 24-hour window, checked again at send time. */
  async enqueueText(tx: unknown, m: { toPhone: string; text: string; options?: { id: string; title: string }[]; dedupeKey: string; kind?: string }) {
    const r = tx as Repos;
    return r.whatsapp.enqueue({ branchId: null, kind: m.kind ?? "reply", toPhone: m.toPhone, patientId: null, templateKey: null, payload: { type: "text", text: m.text.slice(0, 4000), ...(m.options ? { options: m.options } : {}) }, essential: true, dedupeKey: m.dedupeKey });
  }

  async staffReply(actor: Actor, phone: string, text: string) {
    const conv = await this.repos.whatsapp.conversation(phone);
    if (!conv?.lastInboundAt || Date.now() - conv.lastInboundAt.getTime() > limits.whatsapp.freeFormWindowHours * 3_600_000) {
      throw new BlockedError("OUTSIDE_24H_WINDOW", "v.whatsapp.outsideWindow", "text");
    }
    return this.uow.run(async (r) => {
      const res = await this.enqueueText(r, { toPhone: phone, text, dedupeKey: `staff:${crypto.randomUUID()}`, kind: "staff-reply" });
      await r.audit.append(actor, { action: "whatsapp.staff-reply", entity: "Conversation", entityId: phone.slice(-4) });
      return res;
    });
  }

  /** Every check that must pass before a message leaves. Returns an error code or null. */
  async preSendProblem(m: OutboxRecord, provider: WhatsAppProvider, settings: WhatsAppSettings, now: Date): Promise<{ code: string; final: boolean } | null> {
    if (!E164.test(m.toPhone)) return { code: "INVALID_NUMBER", final: true };
    if (!m.essential) {
      if (await this.repos.whatsapp.isOptedOut(m.toPhone)) return { code: "OPTED_OUT", final: true };
      const consent = await this.repos.whatsapp.latestConsent(m.toPhone, "MARKETING");
      if (!consent?.granted) return { code: "NO_MARKETING_CONSENT", final: true };
    }
    const caps = provider.capabilities();
    const p = m.payload;
    if (p.type === "template" || (p.type === "document" && p.template)) {
      const key = p.type === "template" ? p.template : p.template!;
      const vars = (p.type === "template" ? p.variables : p.variables) ?? [];
      const approved: string[] = settings.provider === "panel" ? mappedKeys(settings.panelTemplates) : settings.approvedTemplates;
      if (!approved.includes(key)) return { code: settings.provider === "panel" ? "TEMPLATE_NOT_MAPPED" : "TEMPLATE_NOT_APPROVED", final: true };
      const problem = templateProblems(key, vars);
      if (problem) return { code: problem, final: true };
    }
    if (p.type === "text") {
      const conv = await this.repos.whatsapp.conversation(m.toPhone);
      if (!conv?.lastInboundAt || now.getTime() - conv.lastInboundAt.getTime() > limits.whatsapp.freeFormWindowHours * 3_600_000) {
        return { code: "OUTSIDE_24H_WINDOW", final: true };
      }
      if (p.text.length > caps.maxTextLength) return { code: "TEXT_TOO_LONG", final: true };
    }
    if (p.type === "document" && p.sizeBytes && p.sizeBytes > caps.maxDocumentBytes) return { code: "FILE_TOO_LARGE", final: true };
    return null;
  }

  private async sendOne(m: OutboxRecord, provider: WhatsAppProvider) {
    const caps = provider.capabilities();
    const p = m.payload;
    const key = m.dedupeKey;
    if (p.type === "text") {
      if (p.options?.length) {
        const options = p.options.slice(0, caps.maxOptions);
        if (caps.buttons) return provider.sendOptions({ to: m.toPhone, text: p.text, options, idempotencyKey: key });
        // Fallback: numbered text replies the bot understands.
        const numbered = `${p.text}\n${options.map((o, i) => `${i + 1}. ${o.title}`).join("\n")}`;
        return provider.sendText({ to: m.toPhone, text: numbered, idempotencyKey: key });
      }
      return provider.sendText({ to: m.toPhone, text: p.text, idempotencyKey: key });
    }
    if (p.type === "template") {
      if (caps.templates) return provider.sendTemplate({ to: m.toPhone, template: p.template, language: p.language, variables: p.variables, idempotencyKey: key });
      return provider.sendText({ to: m.toPhone, text: renderTemplate(p.template as TemplateKey, p.language, p.variables), idempotencyKey: key });
    }
    // document: send the template text (with the short-lived link) — the link needs a date-of-birth check.
    const text = p.template ? renderTemplate(p.template as TemplateKey, p.language ?? "en", p.variables ?? []) : (p.caption ?? p.fileName);
    if (caps.templates && p.template) return provider.sendTemplate({ to: m.toPhone, template: p.template, language: p.language ?? "en", variables: p.variables ?? [], idempotencyKey: key });
    return provider.sendText({ to: m.toPhone, text, idempotencyKey: key });
  }

  /** One relay pass. Safe to run in several workers at once (rows are claimed with SKIP LOCKED). */
  async relay(provider: WhatsAppProvider | null, now = new Date(), batch = 25): Promise<RelayResult> {
    const result: RelayResult = { sent: 0, retried: 0, failed: 0, cancelled: 0 };
    await this.repos.whatsapp.failStaleSending(now);
    const settings = await this.getSettings();
    const due = await this.repos.whatsapp.claimDue(now, batch, 120);
    for (const m of due) {
      if (!provider) {
        await this.retryOrFail(m, now, "PROVIDER_UNAVAILABLE", result);
        continue;
      }
      const problem = await this.preSendProblem(m, provider, settings, now);
      if (problem) {
        await this.repos.whatsapp.markFailed(m.id, problem.code);
        if (problem.code === "OPTED_OUT" || problem.code === "NO_MARKETING_CONSENT") result.cancelled++;
        else result.failed++;
        continue;
      }
      let res: SendResult;
      try {
        res = await this.sendOne(m, provider);
      } catch {
        // A provider without idempotency may have sent it: never resend blindly.
        res = provider.capabilities().idempotentSend
          ? { ok: false, retryable: true, errorCode: "PROVIDER_ERROR" }
          : { ok: false, retryable: false, uncertain: true, errorCode: "SEND_UNCERTAIN" };
      }
      if (res.ok) {
        await this.repos.whatsapp.markSent(m.id, res.providerMessageId, new Date(), res.costCentiPaise ?? null);
        result.sent++;
      } else if (res.uncertain) {
        await this.repos.whatsapp.markFailed(m.id, res.errorCode);
        result.failed++;
      } else if (res.retryable) {
        await this.retryOrFail(m, now, res.errorCode, result);
      } else {
        await this.repos.whatsapp.markFailed(m.id, res.errorCode);
        result.failed++;
      }
    }
    return result;
  }

  private async retryOrFail(m: OutboxRecord, now: Date, code: string, result: RelayResult) {
    if (m.attempts >= MAX_SEND_ATTEMPTS) {
      await this.repos.whatsapp.markFailed(m.id, code);
      result.failed++;
    } else {
      await this.repos.whatsapp.markRetry(m.id, new Date(now.getTime() + nextAttemptDelayMs(m.attempts)), code);
      result.retried++;
    }
  }

  accountProblem(now = new Date()) {
    return this.repos.whatsapp.latestAccountProblem(ACCOUNT_PROBLEM_CODES, new Date(now.getTime() - 24 * 3_600_000));
  }

  list(status?: OutboxRecord["status"], limit = 100) {
    return this.repos.whatsapp.list({ status, limit });
  }

  /** A message whose first send may have gone out needs staff to confirm they checked the provider report. */
  async retry(actor: Actor, id: string, acknowledged: AcknowledgedWarning[] = []) {
    const m = await this.repos.whatsapp.findOutbox(id);
    const acks = m?.lastErrorCode && UNCERTAIN_CODES.includes(m.lastErrorCode) ? requireAcknowledged([{ code: "MAYBE_ALREADY_SENT", message: "w.whatsapp.maybeSent" }], acknowledged) : [];
    const ok = await this.repos.whatsapp.retry(id);
    if (ok) await this.repos.audit.append(actor, { action: "whatsapp.retry", entity: "OutboxMessage", entityId: id, reason: reasonsText(acks) });
    return ok;
  }

  // ---------- consent ----------
  async recordConsent(actor: Actor, input: { patientId: string; phone: string | null; kind: "ESSENTIAL_MESSAGES" | "MARKETING" | "DATA_PROCESSING"; granted: boolean; textVersion: string; source: string }) {
    return this.uow.run(async (r) => {
      await r.whatsapp.recordConsent({ branchId: actor.branchId, ...input }, actor.id);
      if (input.phone && input.kind === "MARKETING") {
        if (input.granted) await r.whatsapp.optIn(input.phone);
      }
      await r.audit.append(actor, { action: "consent.record", entity: "Patient", entityId: input.patientId, after: { kind: input.kind, granted: input.granted, textVersion: input.textVersion } });
    });
  }

  consentsForPatient(patientId: string) {
    return this.repos.whatsapp.consentsForPatient(patientId);
  }

  isOptedOut(phone: string) {
    return this.repos.whatsapp.isOptedOut(phone);
  }
}
