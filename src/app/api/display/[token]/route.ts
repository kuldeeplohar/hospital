import { createControlRepositories } from "@/modules/platform/repositories/control.prisma.repository";
import { createTenantContainer } from "@/shared/container";
import { controlDb } from "@/shared/db/control";
import { rateLimit } from "@/shared/db/rate-limit";
import { resolveTenantById } from "@/shared/tenancy/resolve";

export const dynamic = "force-dynamic";

/** Public TV feed: token, room and doctor only. No patient names, no illness. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return Response.json({ error: "not found" }, { status: 404 });
  if (!(await rateLimit(`display:${token}`, 60, 60))) return Response.json({ error: "slow down" }, { status: 429 });
  const display = await createControlRepositories(controlDb()).displays.find(token);
  if (!display) return Response.json({ error: "not found" }, { status: 404 });
  const tenant = await resolveTenantById(display.clientId);
  if (!tenant || !tenant.modules.has("opd")) return Response.json({ error: "not found" }, { status: 404 });
  const board = await createTenantContainer(tenant.db).opd.displayBoard();
  return Response.json({ clinic: tenant.client.name, label: display.label, board, at: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
}
