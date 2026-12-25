import { createControlRepositories } from "@/modules/platform/repositories/control.prisma.repository";
import { MAX_WEBHOOK_BYTES } from "@/modules/whatsapp/services/inbound.service";
import { createTenantContainer } from "@/shared/container";
import { controlDb } from "@/shared/db/control";
import { rateLimit } from "@/shared/db/rate-limit";
import { enqueueJob } from "@/shared/jobs";
import { logger } from "@/shared/logger";
import { resolveTenantById } from "@/shared/tenancy/resolve";
import { resolveProvider } from "@/shared/whatsapp";

export const dynamic = "force-dynamic";

/**
 * WhatsApp webhook. The long random key finds the client; the signature is
 * verified when the provider signs; optional IP allowlist. We store, answer
 * quickly and process in the worker. Duplicates are ignored.
 */
export async function POST(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!/^[A-Za-z0-9_-]{32,100}$/.test(key)) return new Response(null, { status: 404 });
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || null;
  if (!(await rateLimit(`webhook:${key}`, 600, 60))) return new Response(null, { status: 429 });
  const route = await createControlRepositories(controlDb()).webhooks.find(key);
  if (!route) return new Response(null, { status: 404 });
  const tenant = await resolveTenantById(route.clientId);
  if (!tenant || !tenant.modules.has("whatsapp")) return new Response(null, { status: 404 });
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > MAX_WEBHOOK_BYTES) return new Response(null, { status: 413 });
  const body = await req.text();
  const services = createTenantContainer(tenant.db);
  const resolved = await resolveProvider(tenant.client.id, services);
  if (!resolved.provider) return new Response(null, { status: 503 });
  const headers: Record<string, string> = {};
  req.headers.forEach((v, k) => (headers[k.toLowerCase()] = v));
  const outcome = await services.inbound.receive(resolved.provider, { headers, body, ip });
  if (!outcome.ok) {
    logger.warn({ clientId: tenant.client.id, reason: outcome.reason }, "webhook rejected");
    return new Response(null, { status: outcome.status });
  }
  for (const id of outcome.inboundIds) {
    await enqueueJob("whatsapp.process-inbound", { clientId: tenant.client.id, data: { inboundId: id } }, { singletonKey: id });
  }
  return Response.json({ ok: true, accepted: outcome.inboundIds.length, duplicates: outcome.duplicates });
}

export function GET() {
  return new Response(null, { status: 405 });
}
