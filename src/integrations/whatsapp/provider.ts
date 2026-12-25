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
  | { ok: true; providerMessageId: string }
  | { ok: false; retryable: boolean; errorCode: string };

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
}
