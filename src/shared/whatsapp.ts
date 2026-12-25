import { createHmac } from "node:crypto";
import { MockProvider } from "@/integrations/whatsapp/mock.provider";
import type { WhatsAppProvider } from "@/integrations/whatsapp/provider";
import type { TenantContainer } from "@/shared/container";

export type ProviderResolution = { provider: WhatsAppProvider; name: "mock" } | { provider: null; name: "off" | "panel"; reason: string };

/** Per-client mock signing secret, derived so it never needs storing. */
export function mockSecret(clientId: string): string {
  return createHmac("sha256", process.env.AUTH_SECRET ?? "dev").update(`whatsapp-mock:${clientId}`).digest("hex");
}

/**
 * Picks the client's provider. The white-label panel adapter is not built yet:
 * its API document is needed first (endpoints, fields and signature method are
 * never guessed), so "panel" reports that clearly and messages wait in the outbox.
 */
export async function resolveProvider(clientId: string, services: TenantContainer): Promise<ProviderResolution> {
  const s = await services.whatsappSettings();
  if (s.provider === "mock") {
    return { name: "mock", provider: new MockProvider({ record: (phone, dir, body) => services.repos.whatsapp.recordTest(phone, dir, body) }, mockSecret(clientId), { down: s.mockDown }) };
  }
  if (s.provider === "panel") return { provider: null, name: "panel", reason: "PANEL_API_DOCUMENT_NEEDED" };
  return { provider: null, name: "off", reason: "WHATSAPP_OFF" };
}
