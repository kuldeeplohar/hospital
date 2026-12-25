import { failureToError } from "@/shared/action";
import { checkAccess, loadClinicContext } from "@/shared/auth/context";
import { toErrorBody } from "@/shared/errors";

export const dynamic = "force-dynamic";

/** One patient's records as JSON (patient data export request). Audited. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const loaded = await loadClinicContext();
  if (!loaded.ok) { const { status, body } = toErrorBody(failureToError(loaded.failure), "export"); return Response.json(body, { status }); }
  const { ctx } = loaded;
  const f = checkAccess(ctx, { permission: "data.request", write: false });
  if (f) { const { status, body } = toErrorBody(failureToError(f), ctx.meta.requestId); return Response.json(body, { status }); }
  const { id } = await params;
  try {
    const patient = await ctx.services.patients.get(id);
    const ids = await ctx.services.patients.historyIds(id);
    const [appointments, prescriptions, vitals, invoices, payments, certificates, consents] = await Promise.all([
      ctx.services.appointments.listForPatient(ids, 1000),
      ctx.services.prescriptions.listForPatient(ids, 1000),
      ctx.services.opd.vitalsForPatient(ids, 1000),
      Promise.all(ids.map((pid) => ctx.services.billing.listInvoices({ patientId: pid, limit: 100 }))).then((pages) => pages.flatMap((p) => p.items)),
      ctx.services.billing.paymentsForPatient(ids, 1000),
      ctx.services.prescriptions.certificatesForPatient(ids),
      ctx.services.messaging.consentsForPatient(id),
    ]);
    await ctx.services.repos.audit.append(ctx.actor, { action: "patient.export", entity: "Patient", entityId: id });
    const body = JSON.stringify({ exportedAt: new Date().toISOString(), patient, appointments, prescriptions, vitals, invoices, payments, certificates, consents }, null, 2);
    return new Response(body, { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="patient-${patient.uhid}.json"`, "Cache-Control": "no-store" } });
  } catch (err) {
    const { status, body } = toErrorBody(err, ctx.meta.requestId);
    return Response.json(body, { status });
  }
}
