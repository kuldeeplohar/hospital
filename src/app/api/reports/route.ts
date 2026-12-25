import { failureToError } from "@/shared/action";
import { checkAccess, loadClinicContext } from "@/shared/auth/context";
import { addDays, isIsoDate, istDate } from "@/shared/dates";
import { toErrorBody } from "@/shared/errors";

export const dynamic = "force-dynamic";

const csv = (rows: (string | number)[][]) => rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\r\n");

/** CSV of the range reports (amounts in rupees). */
export async function GET(req: Request) {
  const loaded = await loadClinicContext();
  if (!loaded.ok) { const { status, body } = toErrorBody(failureToError(loaded.failure), "reports"); return Response.json(body, { status }); }
  const { ctx } = loaded;
  const f = checkAccess(ctx, { permission: "report.financial", write: false });
  if (f) { const { status, body } = toErrorBody(failureToError(f), ctx.meta.requestId); return Response.json(body, { status }); }
  const u = new URL(req.url);
  const to = isIsoDate(u.searchParams.get("to") ?? "") ? u.searchParams.get("to")! : istDate();
  const from = isIsoDate(u.searchParams.get("from") ?? "") ? u.searchParams.get("from")! : addDays(to, -29);
  try {
    const d = await ctx.services.reports.range(from, to);
    const rows: (string | number)[][] = [["Date", "Payments (Rs)", "Refunds (Rs)", "Net (Rs)"], ...d.byDay.map((x) => [x.day, x.paymentsPaise / 100, x.refundsPaise / 100, (x.paymentsPaise - x.refundsPaise) / 100]), [], ["Doctor", "Visits", "Billed (Rs)"], ...d.doctors.map((x) => [x.doctorName, x.visits, x.billedPaise / 100]), [], ["New patients", d.patients.newPatients], ["Returning patients", d.patients.returningPatients]];
    await ctx.services.repos.audit.append(ctx.actor, { action: "report.export", entity: "Report", after: { from, to } });
    return new Response("\uFEFF" + csv(rows), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="report-${from}-${to}.csv"` } });
  } catch (err) {
    const { status, body } = toErrorBody(err, ctx.meta.requestId);
    return Response.json(body, { status });
  }
}
