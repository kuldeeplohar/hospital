import type { Actor } from "@/modules/core/domain/types";
import type { CoreRepositories } from "@/modules/core/repositories/core.repository";
import type { OpdService } from "@/modules/opd/services/opd.service";
import type { PatientService } from "@/modules/patients/services/patient.service";
import type { ScheduleService } from "@/modules/schedule/services/schedule.service";
import { istDate } from "@/shared/dates";
import { BlockedError, ForbiddenError, NotFoundError, ValidationError, type AcknowledgedWarning } from "@/shared/errors";
import type { UnitOfWork } from "@/shared/uow";
import { reasonsText, requireAcknowledged } from "@/shared/warnings";
import { prescriptionWarnings, type Prescription } from "../domain/types";
import type { PrescriptionRepository } from "../repositories/prescription.repository";
import type { SaveDraftInput } from "../schemas/prescription.schemas";

type Repos = Pick<CoreRepositories, "audit" | "counters"> & { prescriptions: PrescriptionRepository };

export interface PrescriptionNotifier {
  signed(tx: unknown, rx: Prescription): Promise<void>;
}

export class PrescriptionService {
  private notifier: PrescriptionNotifier | null = null;
  constructor(
    private readonly repos: Repos,
    private readonly uow: UnitOfWork<Repos>,
    private readonly opd: OpdService,
    private readonly patients: PatientService,
    private readonly schedule: ScheduleService,
  ) {}

  connectNotifier(n: PrescriptionNotifier) {
    this.notifier = n;
  }

  private assertDoctor(actor: Actor) {
    if (!actor.roleKeys?.includes("doctor") || !actor.permissions.has("prescription.sign")) {
      throw new ForbiddenError("v.rx.doctorOnly", "NOT_A_DOCTOR");
    }
  }

  /** Current prescription for an encounter: the latest version, or a new draft. */
  async openForEncounter(actor: Actor, encounterId: string): Promise<Prescription> {
    const existing = await this.repos.prescriptions.latestForEncounter(encounterId);
    if (existing) return existing;
    const enc = await this.opd.encounter(encounterId);
    if (!enc) throw new NotFoundError("encounter");
    if (!enc.doctorId) throw new BlockedError("NO_DOCTOR", "v.rx.noDoctor");
    return this.uow.run(async (r) => {
      const again = await r.prescriptions.latestForEncounter(encounterId);
      if (again) return again;
      const rx = await r.prescriptions.createDraft(
        { branchId: enc.branchId, encounterId, patientId: enc.patientId, doctorId: enc.doctorId!, versionNo: 1, previousVersionId: null, amendmentReason: null },
        actor.id,
      );
      await r.audit.append(actor, { action: "prescription.draft", entity: "Prescription", entityId: rx.id });
      return rx;
    });
  }

  get(id: string) {
    return this.repos.prescriptions.findById(id);
  }

  followUpsOn(date: string) {
    return this.repos.prescriptions.signedWithFollowUpOn(date);
  }

  listForPatient(patientIds: string[], limit = 20) {
    return this.repos.prescriptions.listForPatient(patientIds, limit);
  }

  /** Autosave of a draft. Warnings are enforced when signing. */
  async saveDraft(actor: Actor, input: SaveDraftInput, overrides: AcknowledgedWarning[] = []): Promise<Prescription> {
    if (input.followUpDate && input.followUpDate < istDate()) throw new ValidationError({ followUpDate: ["v.date.past"] });
    return this.uow.run(async (r) => {
      const rx = await r.prescriptions.findById(input.prescriptionId);
      if (!rx) throw new NotFoundError("prescription");
      if (rx.status !== "DRAFT") throw new BlockedError("RX_SIGNED", "errors.immutable");
      await r.prescriptions.updateDraft(rx.id, input.version, {
        complaints: input.complaints ?? null, findings: input.findings ?? null, diagnosis: input.diagnosis ?? null, advice: input.advice ?? null,
        clinicalNotes: input.clinicalNotes ?? null, followUpDate: input.followUpDate ?? null,
      });
      const overrideFor = (i: number) => overrides.find((o) => o.code === `ALLERGY_${i}`)?.reason ?? null;
      await r.prescriptions.replaceItems(
        rx.id,
        input.items.map((it, i) => ({ medicineName: it.medicineName, dose: it.dose, frequency: it.frequency, durationDays: it.durationDays, route: it.route ?? null, instructions: it.instructions ?? null, allergyOverrideReason: overrideFor(i) })),
        input.labOrders.map((l) => ({ testName: l.testName, notes: l.notes ?? null })),
      );
      return (await r.prescriptions.findById(rx.id))!;
    });
  }

  /**
   * Signing makes the prescription final (the database blocks later edits).
   * Block: not a doctor; Warn: allergy match, duplicate medicine, very long duration.
   */
  async sign(actor: Actor, input: { prescriptionId: string; version: number; acknowledgedWarnings: AcknowledgedWarning[] }): Promise<Prescription> {
    this.assertDoctor(actor);
    const rx = await this.repos.prescriptions.findById(input.prescriptionId);
    if (!rx) throw new NotFoundError("prescription");
    if (rx.status !== "DRAFT") throw new BlockedError("RX_SIGNED", "errors.immutable");
    if (!rx.items.length && !rx.diagnosis && !rx.advice) throw new BlockedError("RX_EMPTY", "v.rx.empty");
    if (rx.followUpDate && rx.followUpDate < istDate()) throw new ValidationError({ followUpDate: ["v.date.past"] });
    const allergies = await this.patients.activeAllergies(rx.patientId);
    const acks = requireAcknowledged(prescriptionWarnings(rx.items, allergies.map((a) => a.allergen)), input.acknowledgedWarnings);
    return this.uow.run(async (r) => {
      // Store allergy override reasons on the items before signing (items are locked after).
      const allergyAcks = acks.filter((a) => a.code.startsWith("ALLERGY_"));
      let version = input.version;
      if (allergyAcks.length) {
        await r.prescriptions.replaceItems(rx.id, rx.items.map((it, i) => ({ ...it, allergyOverrideReason: allergyAcks.find((a) => a.code === `ALLERGY_${i}`)?.reason ?? it.allergyOverrideReason })), rx.labOrders);
        await r.prescriptions.updateDraft(rx.id, version, rx);
        version++;
      }
      await r.prescriptions.sign(rx.id, version, actor.id, new Date());
      if (rx.previousVersionId) await r.prescriptions.markSuperseded(rx.previousVersionId, new Date());
      const signed = (await r.prescriptions.findById(rx.id))!;
      await r.audit.append(actor, { action: "prescription.sign", entity: "Prescription", entityId: rx.id, after: { versionNo: signed.versionNo, items: signed.items.length }, reason: reasonsText(acks) });
      await this.notifier?.signed(r, signed);
      return signed;
    });
  }

  /** Signed prescriptions are never edited: an amendment is a new version with a reason. */
  async amend(actor: Actor, input: { prescriptionId: string; reason: string }): Promise<Prescription> {
    this.assertDoctor(actor);
    return this.uow.run(async (r) => {
      const old = await r.prescriptions.findById(input.prescriptionId);
      if (!old) throw new NotFoundError("prescription");
      if (old.status !== "SIGNED") throw new BlockedError("RX_NOT_SIGNED", "v.rx.notSigned");
      const latest = await r.prescriptions.latestForEncounter(old.encounterId);
      if (latest && latest.id !== old.id) throw new BlockedError("RX_NOT_LATEST", "v.rx.notLatest");
      const draft = await r.prescriptions.createDraft(
        {
          branchId: old.branchId, encounterId: old.encounterId, patientId: old.patientId, doctorId: old.doctorId, versionNo: old.versionNo + 1,
          previousVersionId: old.id, amendmentReason: input.reason, complaints: old.complaints, findings: old.findings, diagnosis: old.diagnosis,
          advice: old.advice, clinicalNotes: old.clinicalNotes, followUpDate: old.followUpDate && old.followUpDate >= istDate() ? old.followUpDate : null,
        },
        actor.id,
      );
      await r.prescriptions.replaceItems(draft.id, old.items.map((i) => ({ ...i, allergyOverrideReason: null })), old.labOrders);
      await r.audit.append(actor, { action: "prescription.amend", entity: "Prescription", entityId: draft.id, before: { id: old.id, versionNo: old.versionNo }, reason: input.reason });
      return (await r.prescriptions.findById(draft.id))!;
    });
  }

  async templates(actor: Actor) {
    const doctor = await this.doctorOf(actor);
    return this.repos.prescriptions.templates(doctor?.id ?? null);
  }

  async saveTemplate(actor: Actor, input: { templateId?: string; name: string; items: { medicineName: string; dose: string; frequency: string; durationDays: number; route?: string; instructions?: string }[] }) {
    const doctor = await this.doctorOf(actor);
    return this.uow.run(async (r) => {
      const t = await r.prescriptions.saveTemplate(
        { id: input.templateId, branchId: actor.branchId, doctorId: doctor?.id ?? null, name: input.name, items: input.items.map((i) => ({ ...i, route: i.route ?? null, instructions: i.instructions ?? null })) },
        actor.id,
      );
      await r.audit.append(actor, { action: "template.save", entity: "MedicineTemplate", entityId: t.id });
      return t;
    });
  }

  async issueCertificate(actor: Actor, input: { patientId: string; encounterId?: string; kind: "FITNESS" | "MEDICAL_LEAVE" | "OTHER"; body: string; fromDate?: string; toDate?: string }) {
    this.assertDoctor(actor);
    const doctor = await this.doctorOf(actor);
    if (!doctor) throw new BlockedError("NO_DOCTOR", "v.rx.noDoctor");
    return this.uow.run(async (r) => {
      const year = istDate().slice(0, 4);
      const number = `CERT-${year}-${String(await r.counters.next("certificate", year)).padStart(5, "0")}`;
      const c = await r.prescriptions.createCertificate(
        { branchId: actor.branchId, number, patientId: input.patientId, encounterId: input.encounterId ?? null, doctorId: doctor.id, kind: input.kind, body: input.body, fromDate: input.fromDate ?? null, toDate: input.toDate ?? null, signedAt: new Date() },
        actor.id,
      );
      await r.audit.append(actor, { action: "certificate.issue", entity: "Certificate", entityId: c.id, after: { number, kind: input.kind } });
      return c;
    });
  }

  certificate(id: string) {
    return this.repos.prescriptions.findCertificate(id);
  }

  certificatesForPatient(ids: string[]) {
    return this.repos.prescriptions.certificatesForPatient(ids);
  }

  private async doctorOf(actor: Actor) {
    return /^[0-9a-f-]{36}$/i.test(actor.id) ? this.schedule.doctorForStaff(actor.id) : null;
  }
}
