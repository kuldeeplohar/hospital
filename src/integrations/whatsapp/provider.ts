/**
 * One interface for every WhatsApp provider. Business code never talks to a
 * provider directly; it goes through the outbox and this interface.
 */
export interface SendTextInput { to: string; text: string; idempotencyKey: string }
export interface SendTemplateInput { to: string; template: string; language: "en" | "hi"; variables: string[]; idempotencyKey: string }
export interface OptionItem { id: string; title: string }
export interface SendOptionsInput { to: string; text: string; options: OptionItem[]; idempotencyKey: string }
export interface SendDocumentInput { to: string; url: string; fileName: string; caption?: string; sizeBytes?: number; idempotencyKey: string }

export type SendResult =
  | { ok: true; providerMessageId: string; /** What the provider charged, in 1/100 paise (₹0.25 = 2500), when it says. */ costCentiPaise?: number }
  | {
      ok: false;
      retryable: boolean;
      errorCode: string;
      /** The request may have reached the provider (timeout, server error). Never resent automatically: staff check the provider's report first. */
      uncertain?: boolean;
    };

/** An approved template as the provider lists it. */
export interface ProviderTemplate {
  id: string;
  name: string;
  language: string;
  category: string;
  /** Body text with {{1}}, {{2}} placeholders. */
  body: string;
  /** Number of distinct body placeholders. */
  placeholders: number;
  /** Carousel and other card templates need card values this app does not send. */
  hasCards: boolean;
}

/** One template to many numbers with the same values (campaigns). */
export interface BroadcastInput {
  contacts: string[];
  templateId: string;
  bodyParams: string[];
  /** Reporting label shown in the provider's panel. Never contains patient data. */
  label: string;
}

export type BroadcastResult =
  | { ok: true; providerRef: string; queued: number; unqueued: number; costCentiPaise: number | null }
  | { ok: false; retryable: boolean; uncertain: boolean; errorCode: string };

export interface RawWebhook {
  headers: Record<string, string>;
  body: string;
  ip: string | null;
}

export type InboundEvent =
  | { type: "message"; eventId: string; from: string; text: string; optionId?: string; at: Date }
  | { type: "status"; eventId: string; providerMessageId: string; status: "sent" | "delivered" | "read" | "failed"; at: Date };

export interface ProviderCapabilities {
  /** Can show tappable buttons or lists. If false, the bot uses numbered text replies. */
  buttons: boolean;
  /** Forwards incoming messages to our webhook. If false, WhatsApp booking is switched off. */
  inbound: boolean;
  documents: boolean;
  templates: boolean;
  /** Signs webhooks, so we can verify them. */
  webhookSignature: boolean;
  /** Accepts our idempotency key, so a retry can never send twice. */
  idempotentSend: boolean;
  /** Sends one template to many numbers in one request (campaigns). */
  broadcast: boolean;
  maxDocumentBytes: number;
  maxTextLength: number;
  maxOptions: number;
}

export interface WhatsAppProvider {
  sendText(input: SendTextInput): Promise<SendResult>;
  sendTemplate(input: SendTemplateInput): Promise<SendResult>;
  sendOptions(input: SendOptionsInput): Promise<SendResult>;
  sendDocument(input: SendDocumentInput): Promise<SendResult>;
  verifyWebhook(request: RawWebhook): Promise<boolean>;
  parseWebhook(request: RawWebhook): Promise<InboundEvent[]>;
  capabilities(): ProviderCapabilities;
  /** Approved templates, when the provider can list them. */
  listTemplates?(): Promise<ProviderTemplate[]>;
  sendBroadcast?(input: BroadcastInput): Promise<BroadcastResult>;
}

/** Counts distinct {{n}} placeholders in a template body. */
export function countPlaceholders(body: string): number {
  const seen = new Set<string>();
  for (const m of body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)) seen.add(m[1]!);
  return seen.size;
}
