import { createHmac } from "node:crypto";
import { MockProvider } from "@/integrations/whatsapp/mock.provider";
import type { WhatsAppProvider } from "@/integrations/whatsapp/provider";
import { SynqerProvider, type FetchLike, type PanelCredentials } from "@/integrations/whatsapp/synqer.provider";
import type { WhatsAppSettings } from "@/modules/whatsapp/domain/types";
import type { TenantContainer } from "@/shared/container";
import { decrypt, encrypt, keyRing } from "@/shared/crypto";

export type ProviderResolution = { provider: WhatsAppProvider; name: "mock" | "panel" } | { provider: null; name: "off" | "panel"; reason: string };

/** Per-client mock signing secret, derived so it never needs storing. */
export function mockSecret(clientId: string): string {
  return createHmac("sha256", process.env.AUTH_SECRET ?? "dev").update(`whatsapp-mock:${clientId}`).digest("hex");
}

export function encryptPanelCredentials(c: PanelCredentials): string {
  return encrypt(JSON.stringify({ username: c.username, password: c.password }), keyRing());
}

export function decryptPanelCredentials(payload: string | null): PanelCredentials | null {
  if (!payload) return null;
  try {
    const v = JSON.parse(decrypt(payload, keyRing())) as Partial<PanelCredentials>;
    return typeof v.username === "string" && typeof v.password === "string" && v.username && v.password ? { username: v.username, password: v.password } : null;
  } catch {
    return null;
  }
}

const DEFAULT_PANEL_BASE_URL = "https://backend-v2.synqer.io";

/** Panel API origin (validated with the rest of the environment at startup). */
export function panelBaseUrl(): string {
  return process.env.WHATSAPP_PANEL_BASE_URL || DEFAULT_PANEL_BASE_URL;
}

/** Builds the panel adapter from saved settings (tests pass their own fetch). */
export function panelProvider(clientId: string, settings: WhatsAppSettings, opts: { fetch?: FetchLike; baseUrl?: string } = {}): SynqerProvider | null {
  const credentials = decryptPanelCredentials(settings.credentialsEncrypted);
  if (!credentials) return null;
  return new SynqerProvider({ baseUrl: opts.baseUrl ?? panelBaseUrl(), credentials, templates: settings.panelTemplates, clientId, fetch: opts.fetch });
}

/** Picks the client's provider. Messages wait in the outbox while none is usable. */
export async function resolveProvider(clientId: string, services: TenantContainer): Promise<ProviderResolution> {
  const s = await services.whatsappSettings();
  if (s.provider === "mock") {
    return { name: "mock", provider: new MockProvider({ record: (phone, dir, body) => services.repos.whatsapp.recordTest(phone, dir, body) }, mockSecret(clientId), { down: s.mockDown }) };
  }
  if (s.provider === "panel") {
    const p = panelProvider(clientId, s);
    return p ? { name: "panel", provider: p } : { provider: null, name: "panel", reason: "PANEL_CREDENTIALS_MISSING" };
  }
  return { provider: null, name: "off", reason: "WHATSAPP_OFF" };
}
