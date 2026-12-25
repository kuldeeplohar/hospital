import type { Appointment } from "@/modules/appointments/domain/types";
import type { AppointmentNotifier } from "@/modules/appointments/services/appointment.service";
import type { BillingNotifier } from "@/modules/billing/services/billing.service";
import type { Invoice } from "@/modules/billing/domain/types";
import type { SettingsService } from "@/modules/core/services/settings.service";
import type { PatientService } from "@/modules/patients/services/patient.service";
import type { Prescription } from "@/modules/prescriptions/domain/types";
import type { PrescriptionNotifier } from "@/modules/prescriptions/services/prescription.service";
import type { ScheduleService } from "@/modules/schedule/services/schedule.service";
import { limits } from "@/shared/config/limits";
import { formatIstDateTime } from "@/shared/dates";
import { formatPaise } from "@/shared/money";
import type { WhatsAppRepository } from "../repositories/whatsapp.repository";
import type { PatientRepository } from "@/modules/patients/repositories/patient.repository";
import type { ScheduleRepository } from "@/modules/schedule/repositories/schedule.repository";

/** Inside a transaction every read goes through the transaction's repositories (no second connection). */
type TxRepos = { patients: PatientRepository; schedule: ScheduleRepository; whatsapp: WhatsAppRepository };
async function readPatient(tx: unknown, id: string) {
  const p = await (tx as TxRepos).patients.findById(id);
  if (!p) throw new Error("patient missing");
  return p;
}
async function readDoctor(tx: unknown, id: string) {
  const d = await (tx as TxRepos).schedule.findDoctor(id);
  if (!d) throw new Error("doctor missing");
  return d;
}
import type { MessagingService } from "./messaging.service";

export interface DocLinkPort {
  /** Public base URL of the clinic (e.g. https://city.clinicsetu.in). */
  baseUrl: string;
  newToken(): { token: string; hash: string };
}

/**
 * Business events -> outbox, inside the same transaction. Message texts never
 * contain a diagnosis, test name or result; documents go as short-lived links
 * that ask for the date of birth, and only to the patient's own number.
 */
export function createNotifiers(deps: {
  messaging: MessagingService;
  patients: PatientService;
  schedule: ScheduleService;
  settings: SettingsService;
  links: DocLinkPort | null;
}) {
  const clinicName = async (tx: unknown) => (await deps.settings.get("clinic.profile", tx)).displayName;

  async function docLink(tx: unknown, patientId: string, fileKey: string, fileName: string, actorId = "system:notifier") {
    if (!deps.links) return null;
    const { token, hash } = deps.links.newToken();
    await (tx as { whatsapp: WhatsAppRepository }).whatsapp.createDocLink(
      { tokenHash: hash, patientId, fileKey, fileName, requiresDob: true, expiresAt: new Date(Date.now() + limits.documentLink.ttlMinutes * 60_000) },
      actorId,
    );
    return `${deps.links.baseUrl}/r/${token}`;
  }

  const appointment: AppointmentNotifier = {
    async booked(tx, appt: Appointment) {
      if (!appt.patientId) return;
      const [patient, doctor] = await Promise.all([readPatient(tx, appt.patientId), readDoctor(tx, appt.doctorId)]);
      await deps.messaging.enqueueTemplate(tx, {
        branchId: appt.branchId, kind: "appointment", toPhone: patient.phone, patientId: patient.id, template: "appointment_confirmation", language: "en",
        variables: [await clinicName(tx), doctor.name, formatIstDateTime(appt.startAt), appt.id.slice(0, 6).toUpperCase()], dedupeKey: `appt-confirm:${appt.id}`,
      });
    },
    async cancelled(tx, appt: Appointment) {
      if (!appt.patientId) return;
      const patient = await readPatient(tx, appt.patientId);
      await deps.messaging.enqueueTemplate(tx, {
        branchId: appt.branchId, kind: "appointment", toPhone: patient.phone, patientId: patient.id, template: "appointment_cancelled", language: "en",
        variables: [await clinicName(tx), formatIstDateTime(appt.startAt)], dedupeKey: `appt-cancel:${appt.id}`,
      });
    },
  };

  const prescription: PrescriptionNotifier = {
    async signed(tx, rx: Prescription) {
      const patient = await readPatient(tx, rx.patientId);
      const link = await docLink(tx, patient.id, `rx:${rx.id}`, `prescription-${patient.uhid}.pdf`);
      if (!link) return;
      await deps.messaging.enqueueTemplate(tx, {
        branchId: rx.branchId, kind: "prescription", toPhone: patient.phone, patientId: patient.id, template: "prescription_ready", language: "en",
        variables: [await clinicName(tx), link], dedupeKey: `rx:${rx.id}`, document: { url: link, fileName: "prescription.pdf" },
      });
    },
  };

  const billing: BillingNotifier = {
    async invoiceFinalized(tx, inv: Invoice) {
      const patient = await readPatient(tx, inv.patientId);
      const link = await docLink(tx, patient.id, `inv:${inv.id}`, `${inv.number ?? "bill"}.pdf`);
      if (!link) return;
      await deps.messaging.enqueueTemplate(tx, {
        branchId: inv.branchId, kind: "bill", toPhone: patient.phone, patientId: patient.id, template: "bill_ready", language: "en",
        variables: [await clinicName(tx), formatPaise(inv.totalPaise), link], dedupeKey: `bill:${inv.id}`, document: { url: link, fileName: "bill.pdf" },
      });
    },
  };

  /** Day-before reminder (job). */
  async function reminder(tx: unknown, appt: Appointment) {
    if (!appt.patientId) return;
    const [patient, doctor] = await Promise.all([readPatient(tx, appt.patientId), readDoctor(tx, appt.doctorId)]);
    await deps.messaging.enqueueTemplate(tx, {
      branchId: appt.branchId, kind: "reminder", toPhone: patient.phone, patientId: patient.id, template: "appointment_reminder", language: "en",
      variables: [await clinicName(tx), doctor.name, formatIstDateTime(appt.startAt)], dedupeKey: `appt-remind:${appt.id}`,
    });
  }

  /** Follow-up reminder for the date the doctor wrote (job). */
  async function followUp(tx: unknown, rx: Prescription) {
    if (!rx.followUpDate) return;
    const [patient, doctor] = await Promise.all([readPatient(tx, rx.patientId), readDoctor(tx, rx.doctorId)]);
    await deps.messaging.enqueueTemplate(tx, {
      branchId: rx.branchId, kind: "follow-up", toPhone: patient.phone, patientId: patient.id, template: "follow_up_reminder", language: "en",
      variables: [await clinicName(tx), doctor.name, rx.followUpDate], dedupeKey: `followup:${rx.id}`,
    });
  }

  /** Approved lab/radiology report: short-lived, date-of-birth-checked link to the patient's own number. */
  async function report(tx: unknown, input: { kind: "LAB" | "RADIOLOGY"; orderId: string; patientId: string; number: string }) {
    const patient = await readPatient(tx, input.patientId);
    const link = await docLink(tx, patient.id, `${input.kind === "LAB" ? "lab" : "rad"}:${input.orderId}`, `${input.number}.pdf`);
    if (!link) return;
    await deps.messaging.enqueueTemplate(tx, {
      branchId: null, kind: "report", toPhone: patient.phone, patientId: patient.id, template: "report_ready", language: "en",
      variables: [await clinicName(tx), link], dedupeKey: `report:${input.orderId}`, document: { url: link, fileName: "report.pdf" },
    });
  }

  return { appointment, prescription, billing, reminder, followUp, docLink, report };
}
