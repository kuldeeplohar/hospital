import { certificateHtml, invoiceHtml, labReportHtml, prescriptionHtml, radiologyReportHtml, receiptHtml, type ClinicHeader, type PatientHeader } from "@/integrations/pdf/documents";
import { renderPdf, type PaperSize } from "@/integrations/pdf/renderer";
import { failureToError } from "@/shared/action";
import { checkAccess, loadClinicContext, type ClinicContext } from "@/shared/auth/context";
import { NotFoundError, toErrorBody } from "@/shared/errors";
import { rateLimit } from "@/shared/db/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function headers(ctx: ClinicContext, patientId: string): Promise<{ clinic: ClinicHeader; patient: PatientHeader }> {
  const profile = await ctx.services.settings.get("clinic.profile");
  const p = await ctx.services.patients.get(patientId);
  return {
    clinic: { name: profile.displayName || ctx.tenant.client.name, address: profile.address, phone: profile.phone, gstin: profile.gstin },
    patient: { name: p.name, uhid: p.uhid, gender: p.gender, dob: p.dob, phone: p.phone },
  };
}

/** PDF downloads: permission checked on every request; access is audited. */
export async function GET(req: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const loaded = await loadClinicContext();
  if (!loaded.ok) {
    const { status, body } = toErrorBody(failureToError(loaded.failure), "pdf");
    return Response.json(body, { status });
  }
  const { ctx } = loaded;
  const { kind, id } = await params;
  const sizeParam = new URL(req.url).searchParams.get("size");
  const size: PaperSize = sizeParam === "A5" ? "A5" : sizeParam === "THERMAL_80" ? "THERMAL_80" : "A4";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  if (!(await rateLimit(`pdf:${ctx.actor.id}`, 60, 60))) return new Response("Too many requests", { status: 429 });
  const need = kind === "prescription" || kind === "certificate" ? "prescription.view" : kind === "lab" ? "lab.view" : kind === "radiology" ? "radiology.view" : "invoice.view";
  const failure = checkAccess(ctx, { permission: need, write: false });
  if (failure) {
    const { status, body } = toErrorBody(failureToError(failure), ctx.meta.requestId);
    return Response.json(body, { status });
  }
  try {
    let html: string;
    let name: string;
    if (kind === "prescription") {
      const rx = await ctx.services.prescriptions.get(id);
      if (!rx) throw new NotFoundError("prescription");
      const { clinic, patient } = await headers(ctx, rx.patientId);
      const doctor = await ctx.services.schedule.getDoctor(rx.doctorId);
      const allergies = (await ctx.services.patients.activeAllergies(rx.patientId)).map((a) => a.allergen);
      html = prescriptionHtml(rx, clinic, patient, doctor, allergies);
      name = `prescription-${patient.uhid}.pdf`;
    } else if (kind === "certificate") {
      const c = await ctx.services.prescriptions.certificate(id);
      if (!c) throw new NotFoundError("certificate");
      const { clinic, patient } = await headers(ctx, c.patientId);
      html = certificateHtml(c, clinic, patient, await ctx.services.schedule.getDoctor(c.doctorId));
      name = `${c.number}.pdf`;
    } else if (kind === "invoice") {
      const { invoice, payments } = await ctx.services.billing.get(id);
      if (ctx.actor.branchScoped && invoice.branchId !== ctx.actor.branchId) throw new NotFoundError("invoice");
      const { clinic, patient } = await headers(ctx, invoice.patientId);
      html = invoiceHtml(invoice, clinic, patient, payments, { compact: size !== "A4" });
      name = `${invoice.number ?? "draft"}.pdf`;
    } else if (kind === "receipt") {
      const p = await findPayment(ctx, id);
      const { clinic, patient } = await headers(ctx, p.patientId);
      const inv = p.invoiceId ? (await ctx.services.billing.get(p.invoiceId)).invoice : null;
      html = receiptHtml(p, clinic, patient, inv?.number ?? null);
      name = `${p.receiptNumber}.pdf`;
    } else if (kind === "lab") {
      const order = await ctx.services.lab.get(id);
      const { clinic, patient } = await headers(ctx, order.patientId);
      html = labReportHtml(order, clinic, patient);
      name = `${order.number}.pdf`;
      if (order.status === "APPROVED") await ctx.services.repos.lab.recordDelivery("LAB", id, "PRINT", ctx.actor.id);
    } else if (kind === "radiology") {
      const o = await ctx.services.radiology.get(id);
      const { clinic, patient } = await headers(ctx, o.patientId);
      html = radiologyReportHtml(o, clinic, patient);
      name = `${o.number}.pdf`;
      if (o.status === "APPROVED") await ctx.services.repos.lab.recordDelivery("RADIOLOGY", id, "PRINT", ctx.actor.id);
    } else {
      return new Response("Not found", { status: 404 });
    }
    await ctx.services.repos.audit.append(ctx.actor, { action: `pdf.${kind}`, entity: kind, entityId: id });
    const pdf = await renderPdf(html, kind === "receipt" ? "THERMAL_80" : size);
    return new Response(new Uint8Array(pdf), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${name.replace(/[^\w.-]/g, "_")}"`, "Cache-Control": "private, no-store" },
    });
  } catch (err) {
    const { status, body } = toErrorBody(err, ctx.meta.requestId);
    return Response.json(body, { status });
  }
}

async function findPayment(ctx: ClinicContext, id: string) {
  const p = await ctx.services.billing.paymentById(id);
  if (!p) throw new NotFoundError("payment");
  return p;
}
