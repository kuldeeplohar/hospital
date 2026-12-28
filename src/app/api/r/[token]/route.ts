import { z } from "zod";
import { certificateHtml, invoiceHtml, labReportHtml, prescriptionHtml, radiologyReportHtml } from "@/integrations/pdf/documents";
import { renderPdf } from "@/integrations/pdf/renderer";
import { storage } from "@/integrations/storage";
import { systemActor } from "@/modules/core/domain/types";
import { requestMeta, currentTenant } from "@/shared/auth/context";
import { createTenantContainer } from "@/shared/container";
import { isIsoDate } from "@/shared/dates";
import { rateLimit } from "@/shared/db/rate-limit";
import { hindiDigitsToAscii } from "@/shared/validation/normalize";

export const dynamic = "force-dynamic";

const body = z.strictObject({ dob: z.string().max(20) });

/** Opens a shared document after the date-of-birth check. The link is short-lived and attempts are limited. */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return Response.json({ error: "NOT_FOUND" }, { status: 404 });
  const meta = await requestMeta();
  if (!(await rateLimit(`doclink:${meta.ip ?? "unknown"}`, 20, 600))) return Response.json({ error: "RATE_LIMITED" }, { status: 429 });
  const tenant = await currentTenant();
  if (!tenant) return Response.json({ error: "NOT_FOUND" }, { status: 404 });
  const parsed = body.safeParse(await req.json().catch(() => ({})));
  const dob = parsed.success ? hindiDigitsToAscii(parsed.data.dob.trim()) : "";
  if (!isIsoDate(dob)) return Response.json({ error: "WRONG_DOB" }, { status: 400 });
  const services = createTenantContainer(tenant.db);
  const res = await services.docLinks.check(token, dob);
  if (!res.ok) return Response.json({ error: res.reason }, { status: res.reason === "WRONG_DOB" ? 400 : res.reason === "LOCKED" ? 429 : 404 });
  const branch = await services.repos.branches.defaultBranch();
  await services.repos.audit.append(systemActor("doc-link", branch.id), { action: "doclink.open", entity: "Patient", entityId: res.patientId, after: { file: res.fileKey.split(":")[0] } });
  let pdf: Uint8Array;
  const [kind, id] = res.fileKey.split(":");
  const profile = await services.settings.get("clinic.profile");
  const clinic = { name: profile.displayName, address: profile.address, phone: profile.phone, gstin: profile.gstin };
  const p = await services.patients.get(res.patientId);
  const patient = { name: p.name, uhid: p.uhid, gender: p.gender, dob: p.dob, phone: p.phone };
  if (kind === "rx" && id) {
    const rx = await services.prescriptions.get(id);
    if (!rx || rx.status !== "SIGNED") return Response.json({ error: "NOT_FOUND" }, { status: 404 });
    pdf = await renderPdf(prescriptionHtml(rx, clinic, patient, await services.schedule.getDoctor(rx.doctorId), (await services.patients.activeAllergies(p.id)).map((a) => a.allergen)));
  } else if (kind === "inv" && id) {
    const { invoice, payments } = await services.billing.get(id);
    pdf = await renderPdf(invoiceHtml(invoice, clinic, patient, payments));
  } else if (kind === "cert" && id) {
    const c = await services.prescriptions.certificate(id);
    if (!c) return Response.json({ error: "NOT_FOUND" }, { status: 404 });
    pdf = await renderPdf(certificateHtml(c, clinic, patient, await services.schedule.getDoctor(c.doctorId)));
  } else if (kind === "lab" && id) {
    // Only approved reports open; every opening is a recorded delivery (the database refuses unapproved ones).
    const order = await services.lab.get(id);
    if (order.status !== "APPROVED") return Response.json({ error: "NOT_FOUND" }, { status: 404 });
    await services.repos.lab.recordDelivery("LAB", id, "LINK", "system:doc-link");
    pdf = await renderPdf(labReportHtml(order, clinic, patient));
  } else if (kind === "rad" && id) {
    const o = await services.radiology.get(id);
    if (o.status !== "APPROVED") return Response.json({ error: "NOT_FOUND" }, { status: 404 });
    await services.repos.lab.recordDelivery("RADIOLOGY", id, "LINK", "system:doc-link");
    pdf = await renderPdf(radiologyReportHtml(o, clinic, patient));
  } else {
    pdf = await storage(tenant.db).get(res.fileKey);
  }
  return new Response(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${res.fileName.replace(/[^\w.-]/g, "_")}"`, "Cache-Control": "no-store" },
  });
}
