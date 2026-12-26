import { createHmac } from "node:crypto";
import { safeEqual } from "@/shared/crypto";
import { countPlaceholders, type BroadcastInput, type BroadcastResult, type InboundEvent, type ProviderCapabilities, type ProviderTemplate, type RawWebhook, type SendDocumentInput, type SendOptionsInput, type SendResult, type SendTemplateInput, type SendTextInput, type WhatsAppProvider } from "./provider";
import { TEMPLATES, renderTemplate, type TemplateKey } from "./templates";

/** Demo catalogue the mock "panel" lists: our message texts plus two campaign templates. */
export function mockTemplateCatalog(): ProviderTemplate[] {
  const ours = (Object.keys(TEMPLATES) as TemplateKey[]).flatMap((k) =>
    (["en", "hi"] as const).map((lang) => {
      const body = renderTemplate(k, lang, TEMPLATES[k].variables.map((_v, i) => `{{${i + 1}}}`));
      return { id: `mock-${k}-${lang}`, name: k, language: lang, category: k === "login_code" ? "AUTHENTICATION" : "UTILITY", body, placeholders: countPlaceholders(body), hasCards: false };
    }),
  );
  const extra = [
    { id: "mock-health_camp-en", name: "health_camp", language: "en", category: "MARKETING", body: "{{1}}: Free health check-up camp on {{2}}. Reply STOP to stop such messages." },
    { id: "mock-health_camp-hi", name: "health_camp", language: "hi", category: "MARKETING", body: "{{1}}: {{2}} को मुफ़्त स्वास्थ्य जाँच शिविर। ऐसे संदेश बंद करने के लिए STOP लिखें।" },
    { id: "mock-clinic_notice-en", name: "clinic_notice", language: "en", category: "UTILITY", body: "{{1}}: {{2}}" },
  ].map((t) => ({ ...t, placeholders: countPlaceholders(t.body), hasCards: false }));
  return [...ours, ...extra];
}

/** Where the mock keeps what it "sent", so the in-app phone screen can show it. */
export interface MockMessageStore {
  record(phone: string, direction: "IN" | "OUT", body: Record<string, unknown>): Promise<void>;
}

/**
 * Mock provider for development, tests and demos. It never calls the internet.
 * Webhooks are signed with HMAC-SHA256 like a real provider, so the full
 * verify -> parse -> process path is exercised. Set `down` to simulate an outage.
 */
export class MockProvider implements WhatsAppProvider {
  constructor(
    private readonly store: MockMessageStore,
    private readonly secret: string,
    private readonly opts: { down?: boolean; buttons?: boolean; inbound?: boolean } = {},
  ) {}

  capabilities(): ProviderCapabilities {
    return {
      buttons: this.opts.buttons ?? true, inbound: this.opts.inbound ?? true, documents: true, templates: true, webhookSignature: true,
      idempotentSend: true, broadcast: true, maxDocumentBytes: 16 * 1024 * 1024, maxTextLength: 4096, maxOptions: 10,
    };
  }

  private async out(to: string, body: Record<string, unknown>, key: string): Promise<SendResult> {
    if (this.opts.down) return { ok: false, retryable: true, errorCode: "PROVIDER_DOWN" };
    await this.store.record(to, "OUT", body);
    return { ok: true, providerMessageId: `mock-${key}` };
  }

  sendText(i: SendTextInput) { return this.out(i.to, { type: "text", text: i.text }, i.idempotencyKey); }
  sendTemplate(i: SendTemplateInput) { return this.out(i.to, { type: "template", template: i.template, language: i.language, variables: i.variables }, i.idempotencyKey); }
  sendOptions(i: SendOptionsInput) { return this.out(i.to, { type: "options", text: i.text, options: i.options }, i.idempotencyKey); }
  sendDocument(i: SendDocumentInput) { return this.out(i.to, { type: "document", url: i.url, fileName: i.fileName, caption: i.caption ?? null }, i.idempotencyKey); }

  async listTemplates(): Promise<ProviderTemplate[]> {
    if (this.opts.down) throw new Error("PROVIDER_DOWN");
    return mockTemplateCatalog();
  }

  async sendBroadcast(i: BroadcastInput): Promise<BroadcastResult> {
    if (this.opts.down) return { ok: false, retryable: true, uncertain: false, errorCode: "PROVIDER_DOWN" };
    const t = mockTemplateCatalog().find((x) => x.id === i.templateId);
    if (!t) return { ok: false, retryable: false, uncertain: false, errorCode: "PANEL_TEMPLATE_INVALID" };
    const text = t.body.replace(/\{\{(\d+)\}\}/g, (_m, n: string) => i.bodyParams[Number(n) - 1] ?? "");
    const unique = [...new Set(i.contacts)];
    for (const to of unique) await this.store.record(to, "OUT", { type: "campaign", template: t.name, text });
    return { ok: true, providerRef: `mock-${crypto.randomUUID()}`, queued: unique.length, unqueued: 0, costCentiPaise: null };
  }

  sign(body: string): string {
    return createHmac("sha256", this.secret).update(body).digest("hex");
  }

  async verifyWebhook(req: RawWebhook): Promise<boolean> {
    const sig = req.headers["x-mock-signature"];
    return !!sig && safeEqual(sig, this.sign(req.body));
  }

  async parseWebhook(req: RawWebhook): Promise<InboundEvent[]> {
    const data = JSON.parse(req.body) as { events?: unknown };
    if (!Array.isArray(data.events)) throw new Error("UNKNOWN_FORMAT");
    return data.events.map((e) => {
      const ev = e as { id?: unknown; from?: unknown; text?: unknown; optionId?: unknown; at?: unknown };
      if (typeof ev.id !== "string" || typeof ev.from !== "string" || typeof ev.text !== "string") throw new Error("UNKNOWN_FORMAT");
      return { type: "message" as const, eventId: ev.id, from: ev.from, text: ev.text, optionId: typeof ev.optionId === "string" ? ev.optionId : undefined, at: typeof ev.at === "string" ? new Date(ev.at) : new Date() };
    });
  }

  /** Builds a signed webhook as the provider would send it (used by the test screen and tests). */
  buildInbound(from: string, text: string, eventId = crypto.randomUUID(), optionId?: string): RawWebhook {
    const body = JSON.stringify({ events: [{ id: eventId, from, text, optionId, at: new Date().toISOString() }] });
    return { headers: { "x-mock-signature": this.sign(body), "content-type": "application/json" }, body, ip: "127.0.0.1" };
  }
}
