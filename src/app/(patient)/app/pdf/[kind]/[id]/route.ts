import { invoiceHtml, labReportHtml, prescriptionHtml, type ClinicHeader, type PatientHeader } from "@/integrations/pdf/documents";
import { renderPdf } from "@/integrations/pdf/renderer";
import { loadPatientContext } from "@/shared/auth/patient";
import { rateLimit } from "@/shared/db/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const notFound = () => new Response("Not found", { status: 404 });

/**
 * Patient app documents. The record must belong to a patient on the signed-in
 * phone number, and only final bills, signed prescriptions and approved lab
 * reports are served.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const ctx = await loadPatientContext();
  if (!ctx?.session) return new Response("Sign in again", { status: 401 });
  const { kind, id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return notFound();
  if (!(await rateLimit(`app-pdf:${ctx.session.phone}`, 30, 60))) return new Response("Too many requests", { status: 429 });
  const familyIds = new Set<string>();
  for (const f of ctx.family) for (const hid of await ctx.services.patients.historyIds(f.id)) familyIds.add(hid);
  const header = async (patientId: string): Promise<{ clinic: ClinicHeader; patient: PatientHeader }> => {
    const profile = await ctx.services.settings.get("clinic.profile");
    const p = await ctx.services.patients.get(patientId);
    return { clinic: { name: profile.displayName || ctx.tenant.client.name, address: profile.address, phone: profile.phone, gstin: profile.gstin }, patient: { name: p.name, uhid: p.uhid, gender: p.gender, dob: p.dob, phone: p.phone } };
  };
  let html: string;
  let name: string;
  try {
    if (kind === "prescription" && ctx.tenant.modules.has("prescriptions")) {
      const rx = await ctx.services.prescriptions.get(id);
      if (!rx || !familyIds.has(rx.patientId) || rx.status !== "SIGNED") return notFound();
      const { clinic, patient } = await header(rx.patientId);
      const allergies = (await ctx.services.patients.activeAllergies(rx.patientId)).map((a) => a.allergen);
      html = prescriptionHtml(rx, clinic, patient, await ctx.services.schedule.getDoctor(rx.doctorId), allergies);
      name = `prescription-${patient.uhid}.pdf`;
    } else if (kind === "invoice" && ctx.tenant.modules.has("billing")) {
      const { invoice, payments } = await ctx.services.billing.get(id);
      if (!familyIds.has(invoice.patientId) || invoice.status !== "FINAL") return notFound();
      const { clinic, patient } = await header(invoice.patientId);
      html = invoiceHtml(invoice, clinic, patient, payments, { compact: false });
      name = `${invoice.number}.pdf`;
    } else if (kind === "lab" && ctx.tenant.modules.has("lab")) {
      const order = await ctx.services.lab.get(id);
      if (!familyIds.has(order.patientId) || order.status !== "APPROVED") return notFound();
      const { clinic, patient } = await header(order.patientId);
      html = labReportHtml(order, clinic, patient);
      name = `${order.number}.pdf`;
    } else {
      return notFound();
    }
  } catch {
    return notFound();
  }
  const pdf = await renderPdf(html, "A4");
  return new Response(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${name}"`, "Cache-Control": "private, no-store" },
  });
}
