import { localStorage } from "@/integrations/storage";

export const dynamic = "force-dynamic";

/** Serves local-development files for a valid, unexpired signed token only. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const local = localStorage();
  if (!local) return new Response("Not found", { status: 404 });
  const { token } = await params;
  const v = local.verify(token);
  if (!v) return new Response("Link expired", { status: 410 });
  const body = await local.get(v.key);
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": await local.mime(v.key),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": v.name ? `attachment; filename="${v.name.replace(/[^\w.-]/g, "_")}"` : "inline",
    },
  });
}
