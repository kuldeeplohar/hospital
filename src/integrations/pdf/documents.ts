import type { Invoice, Payment } from "@/modules/billing/domain/types";
import type { Certificate, Prescription } from "@/modules/prescriptions/domain/types";
import { ageOn, formatDate, formatIstDateTime } from "@/shared/dates";
import { formatPaise } from "@/shared/money";
import { escapeHtml as e } from "./renderer";

export interface ClinicHeader {
  name: string;
  address?: string | null;
  phone?: string | null;
  gstin?: string | null;
}

export interface PatientHeader {
  name: string;
  uhid: string;
  gender: string;
  dob: string | null;
  phone: string | null;
}

function header(c: ClinicHeader, title: string, right = "") {
  return `<div class="hdr"><div><h1>${e(c.name)}</h1><div class="muted">${e(c.address ?? "")}</div>
    <div class="muted">${c.phone ? `Ph: ${e(c.phone)}` : ""} ${c.gstin ? ` · GSTIN: ${e(c.gstin)}` : ""}</div></div>
    <div style="text-align:right"><strong>${e(title)}</strong><div>${right}</div></div></div>`;
}

function patientLine(p: PatientHeader) {
  const age = p.dob ? `${ageOn(p.dob)} y` : "";
  return `<div class="box"><strong>${e(p.name)}</strong> · UHID ${e(p.uhid)} · ${e(age)} ${e(p.gender)} ${p.phone ? `· ${e(p.phone)}` : ""}</div>`;
}

export function prescriptionHtml(rx: Prescription, clinic: ClinicHeader, patient: PatientHeader, doctor: { name: string; qualification: string | null; registrationNo: string | null }, allergies: string[]) {
  const items = rx.items
    .map((i, n) => `<tr><td>${n + 1}</td><td><strong>${e(i.medicineName)}</strong>${i.instructions ? `<div class="muted">${e(i.instructions)}</div>` : ""}</td><td>${e(i.dose)}</td><td>${e(i.frequency)}</td><td>${i.durationDays} d</td></tr>`)
    .join("");
  return `${header(clinic, "Prescription / पर्चा", `${rx.signedAt ? formatIstDateTime(rx.signedAt) : "DRAFT"}${rx.versionNo > 1 ? ` · v${rx.versionNo}` : ""}`)}
    ${patientLine(patient)}
    ${allergies.length ? `<div class="allergy">Allergies / एलर्जी: ${e(allergies.join(", "))}</div>` : ""}
    ${rx.complaints ? `<h2>Complaints</h2><div>${e(rx.complaints)}</div>` : ""}
    ${rx.findings ? `<h2>Findings</h2><div>${e(rx.findings)}</div>` : ""}
    ${rx.diagnosis ? `<h2>Diagnosis</h2><div>${e(rx.diagnosis)}</div>` : ""}
    ${rx.items.length ? `<h2>℞</h2><table><thead><tr><th>#</th><th>Medicine</th><th>Dose</th><th>Frequency</th><th>Duration</th></tr></thead><tbody>${items}</tbody></table>` : ""}
    ${rx.labOrders.length ? `<h2>Tests / जाँच</h2><ul>${rx.labOrders.map((l) => `<li>${e(l.testName)}${l.notes ? ` — ${e(l.notes)}` : ""}</li>`).join("")}</ul>` : ""}
    ${rx.advice ? `<h2>Advice / सलाह</h2><div style="white-space:pre-wrap">${e(rx.advice)}</div>` : ""}
    ${rx.followUpDate ? `<h2>Follow-up / दोबारा दिखाएँ</h2><div>${formatDate(rx.followUpDate)}</div>` : ""}
    ${rx.amendmentReason ? `<p class="muted">Amended: ${e(rx.amendmentReason)}</p>` : ""}
    <div style="margin-top:40px;text-align:right"><strong>${e(doctor.name)}</strong><div class="muted">${e(doctor.qualification ?? "")}</div><div class="muted">${doctor.registrationNo ? `Reg. ${e(doctor.registrationNo)}` : ""}</div></div>`;
}

export function invoiceHtml(inv: Invoice, clinic: ClinicHeader, patient: PatientHeader, payments: Payment[], opts: { compact?: boolean } = {}) {
  const hasTax = inv.lines.some((l) => l.taxRateBp > 0);
  const rows = inv.lines
    .map((l) => `<tr><td>${e(l.description)}${l.hsnSac ? `<div class="muted">HSN/SAC ${e(l.hsnSac)}</div>` : ""}</td><td class="r">${l.quantity}</td><td class="r">${formatPaise(l.unitPricePaise, { symbol: false })}</td>
      ${opts.compact ? "" : `<td class="r">${formatPaise(l.discountPaise, { symbol: false })}</td>`}${hasTax && !opts.compact ? `<td class="r">${l.taxRateBp / 100}%</td>` : ""}<td class="r">${formatPaise(l.totalPaise, { symbol: false })}</td></tr>`)
    .join("");
  const tax = inv.lines.reduce((a, l) => ({ c: a.c + l.cgstPaise, s: a.s + l.sgstPaise, i: a.i + l.igstPaise }), { c: 0, s: 0, i: 0 });
  return `${header(clinic, inv.status === "FINAL" ? (hasTax ? "Tax Invoice" : "Bill of Supply") : "Draft bill", `${e(inv.number ?? "DRAFT")}<br>${formatDate(inv.businessDate)}`)}
    ${patientLine(patient)}
    ${inv.buyerGstin ? `<div>Buyer GSTIN: ${e(inv.buyerGstin)}</div>` : ""}
    <table><thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Rate</th>${opts.compact ? "" : `<th class="r">Disc.</th>`}${hasTax && !opts.compact ? `<th class="r">GST</th>` : ""}<th class="r">Amount</th></tr></thead><tbody>${rows}</tbody></table>
    <table style="margin-top:6px;width:auto;margin-left:auto">
      <tr><td>Subtotal</td><td class="r">${formatPaise(inv.subtotalPaise)}</td></tr>
      ${inv.discountPaise ? `<tr><td>Discount</td><td class="r">-${formatPaise(inv.discountPaise)}</td></tr>` : ""}
      ${tax.c ? `<tr><td>CGST</td><td class="r">${formatPaise(tax.c)}</td></tr><tr><td>SGST</td><td class="r">${formatPaise(tax.s)}</td></tr>` : ""}
      ${tax.i ? `<tr><td>IGST</td><td class="r">${formatPaise(tax.i)}</td></tr>` : ""}
      <tr><td><strong>Total</strong></td><td class="r"><strong>${formatPaise(inv.totalPaise)}</strong></td></tr>
      ${inv.creditedPaise ? `<tr><td>Credit notes</td><td class="r">-${formatPaise(inv.creditedPaise)}</td></tr>` : ""}
      <tr><td>Paid</td><td class="r">${formatPaise(inv.paidPaise - inv.refundedPaise)}</td></tr>
      <tr><td><strong>Due</strong></td><td class="r"><strong>${formatPaise(inv.duePaise)}</strong></td></tr>
    </table>
    ${payments.length ? `<h2>Payments</h2><table><tbody>${payments.map((p) => `<tr><td>${e(p.receiptNumber)}</td><td>${e(p.mode)}${p.reference ? ` (${e(p.reference)})` : ""}</td><td class="r">${formatPaise(p.amountPaise)}</td></tr>`).join("")}</tbody></table>` : ""}
    <p class="muted" style="margin-top:16px">Computer-generated document.</p>`;
}

export function receiptHtml(p: Payment, clinic: ClinicHeader, patient: PatientHeader, invoiceNumber: string | null) {
  return `<div style="text-align:center"><strong>${e(clinic.name)}</strong><div>${e(clinic.phone ?? "")}</div></div><hr>
    <div>Receipt: ${e(p.receiptNumber)}</div><div>${formatIstDateTime(p.createdAt)}</div><div>${e(patient.name)} (${e(patient.uhid)})</div>
    ${invoiceNumber ? `<div>Bill: ${e(invoiceNumber)}</div>` : `<div>${p.kind === "ADVANCE" ? "Advance deposit" : ""}</div>`}<hr>
    <div style="font-size:14pt"><strong>${formatPaise(p.amountPaise)}</strong> — ${e(p.mode)}${p.reference ? ` (${e(p.reference)})` : ""}</div><hr><div style="text-align:center">धन्यवाद / Thank you</div>`;
}

export function certificateHtml(c: Certificate, clinic: ClinicHeader, patient: PatientHeader, doctor: { name: string; qualification: string | null; registrationNo: string | null }) {
  const title = c.kind === "FITNESS" ? "Fitness Certificate" : c.kind === "MEDICAL_LEAVE" ? "Medical Certificate" : "Certificate";
  return `${header(clinic, title, `${e(c.number)}<br>${formatIstDateTime(c.signedAt)}`)}${patientLine(patient)}
    ${c.fromDate ? `<p>From ${formatDate(c.fromDate)}${c.toDate ? ` to ${formatDate(c.toDate)}` : ""}</p>` : ""}
    <div style="white-space:pre-wrap;margin-top:12px">${e(c.body)}</div>
    <div style="margin-top:60px;text-align:right"><strong>${e(doctor.name)}</strong><div class="muted">${e(doctor.qualification ?? "")}</div><div class="muted">${doctor.registrationNo ? `Reg. ${e(doctor.registrationNo)}` : ""}</div></div>`;
}

export function labReportHtml(order: import("@/modules/lab/domain/types").LabOrderView, clinic: ClinicHeader, patient: PatientHeader) {
  const approved = order.status === "APPROVED";
  const rows = order.tests
    .map((t) => {
      const r = t.result;
      const value = r ? (r.valueNumber !== null ? String(r.valueNumber) : (r.valueText ?? "")) : "—";
      const range = t.range ? `${t.range.low ?? ""} – ${t.range.high ?? ""}` : "";
      const flag = r && r.flag !== "NORMAL" ? ` <strong>(${r.flag.replace("_", " ")})</strong>` : "";
      return `<tr><td>${e(t.testName)}</td><td>${e(value)}${flag}</td><td>${e(t.unit ?? "")}</td><td>${e(range)}</td></tr>`;
    })
    .join("");
  return `${header(clinic, "Laboratory report", `${e(order.number)}<br>${order.approvedAt ? formatIstDateTime(order.approvedAt) : ""}`)}
    ${approved ? "" : `<div class="box" style="border:3px solid #000;font-weight:700;text-align:center">NOT APPROVED — NOT FOR THE PATIENT</div>`}
    ${patientLine(patient)}
    <table><thead><tr><th>Test</th><th>Result</th><th>Unit</th><th>Reference range</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="muted" style="margin-top:16px">Reference ranges are set and approved by the laboratory.</p>`;
}

export function radiologyReportHtml(o: { number: string; modality: string; studyName: string; reportText: string | null; status: string; approvedAt: Date | null }, clinic: ClinicHeader, patient: PatientHeader) {
  return `${header(clinic, "Radiology report", `${e(o.number)}<br>${o.approvedAt ? formatIstDateTime(o.approvedAt) : ""}`)}
    ${o.status === "APPROVED" ? "" : `<div class="box" style="border:3px solid #000;font-weight:700;text-align:center">NOT APPROVED — NOT FOR THE PATIENT</div>`}
    ${patientLine(patient)}<h2>${e(o.modality)}: ${e(o.studyName)}</h2><div style="white-space:pre-wrap">${e(o.reportText ?? "")}</div>`;
}
