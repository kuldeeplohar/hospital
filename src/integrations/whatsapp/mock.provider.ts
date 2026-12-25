import { createHmac } from "node:crypto";
import { safeEqual } from "@/shared/crypto";
import type { InboundEvent, ProviderCapabilities, RawWebhook, SendDocumentInput, SendOptionsInput, SendResult, SendTemplateInput, SendTextInput, WhatsAppProvider } from "./provider";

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
      idempotentSend: true, maxDocumentBytes: 16 * 1024 * 1024, maxTextLength: 4096, maxOptions: 10,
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
