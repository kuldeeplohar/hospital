import { storage, verifyFileToken } from "@/integrations/storage";
import { currentTenant } from "@/shared/auth/context";
import { resolveTenantById } from "@/shared/tenancy/resolve";

export const dynamic = "force-dynamic";

/** Serves a file from the client's database for a valid, unexpired signed token only. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const v = verifyFileToken(token);
  if (!v) return new Response("Link expired", { status: 410 });
  // On a clinic's own address, only that clinic's files open.
  const here = await currentTenant();
  if (here && here.client.id !== v.clientId) return new Response("Not found", { status: 404 });
  const tenant = here ?? (await resolveTenantById(v.clientId));
  if (!tenant) return new Response("Not found", { status: 404 });
  const file = await storage(tenant.db).read(v.key);
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "Content-Type": file.mimeType,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": v.name ? `attachment; filename="${v.name.replace(/[^\w.-]/g, "_")}"` : "inline",
    },
  });
}
