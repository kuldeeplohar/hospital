import { controlPool } from "@/shared/db/control";

export const dynamic = "force-dynamic";

/** Liveness: GET /api/health. Readiness (database reachable): GET /api/health?ready=1 */
export async function GET(req: Request) {
  const ready = new URL(req.url).searchParams.get("ready");
  if (!ready) return Response.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
  const started = Date.now();
  try {
    await controlPool().query("SELECT 1");
    const jobs = await controlPool().query<{ n: string }>(`SELECT count(*)::text AS n FROM pgboss.job WHERE state = 'failed' AND completed_on > now() - interval '1 hour'`).catch(() => ({ rows: [{ n: "unknown" }] }));
    return Response.json({ status: "ready", dbMs: Date.now() - started, failedJobsLastHour: jobs.rows[0]?.n }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ status: "not-ready" }, { status: 503 });
  }
}
