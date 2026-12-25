import { z } from "zod";

export interface OutboxRecord {
  id: string;
  kind: string;
  toPhone: string;
  patientId: string | null;
  templateKey: string | null;
  payload: OutboxPayload;
  essential: boolean;
  status: "PENDING" | "SENDING" | "SENT" | "FAILED" | "CANCELLED";
  attempts: number;
  nextAttemptAt: Date;
  lastErrorCode: string | null;
  providerMessageId: string | null;
  dedupeKey: string;
  createdAt: Date;
  sentAt: Date | null;
}

export type OutboxPayload =
  | { type: "text"; text: string; options?: { id: string; title: string }[] }
  | { type: "template"; template: string; language: "en" | "hi"; variables: string[] }
  | { type: "document"; url: string; fileName: string; caption?: string; sizeBytes?: number; template?: string; language?: "en" | "hi"; variables?: string[] };

export const whatsappSettingsSchema = z.strictObject({
  provider: z.enum(["off", "mock", "panel"]),
  approvedTemplates: z.array(z.string().max(60)).max(50),
  ipAllowlist: z.array(z.string().regex(/^[0-9a-fA-F:.]{3,45}$/)).max(20),
  credentialsEncrypted: z.string().max(4000).nullable(),
  credentialsLast4: z.string().max(4).nullable(),
  bookingEnabled: z.boolean(),
  mockDown: z.boolean(),
});
export type WhatsAppSettings = z.output<typeof whatsappSettingsSchema>;

export const defaultWhatsAppSettings: WhatsAppSettings = {
  provider: "mock",
  approvedTemplates: ["appointment_confirmation", "appointment_reminder", "appointment_cancelled", "follow_up_reminder", "bill_ready", "prescription_ready", "report_ready"],
  ipAllowlist: [],
  credentialsEncrypted: null,
  credentialsLast4: null,
  bookingEnabled: true,
  mockDown: false,
};

/** STOP and BAND KARO stop non-essential messages at once. */
export function isStopWord(text: string): boolean {
  const t = text.trim().toLowerCase().replace(/\s+/g, " ");
  return ["stop", "band karo", "बंद करो", "unsubscribe", "stop all"].includes(t);
}

export function isStartWord(text: string): boolean {
  const t = text.trim().toLowerCase();
  return ["start", "chalu karo", "चालू करो", "subscribe"].includes(t);
}

/** Retry backoff for temporary errors: 1, 2, 4, 8, 16 minutes, then give up. */
export const MAX_SEND_ATTEMPTS = 6;
export function nextAttemptDelayMs(attempts: number): number {
  return Math.min(16, 2 ** Math.max(0, attempts - 1)) * 60_000;
}
