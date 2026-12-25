import { sameBranchOrNotFound, type Actor } from "@/modules/core/domain/types";
import type { CoreRepositories } from "@/modules/core/repositories/core.repository";
import type { SettingsService } from "@/modules/core/services/settings.service";
import type { IpdService } from "@/modules/ipd/services/ipd.service";
import { vitalsWarnings } from "@/modules/opd/domain/types";
import type { OpdService } from "@/modules/opd/services/opd.service";
import type { PatientService } from "@/modules/patients/services/patient.service";
import { istDate } from "@/shared/dates";
import { BlockedError, ForbiddenError, NotFoundError, ValidationError, type AcknowledgedWarning } from "@/shared/errors";
import type { UnitOfWork } from "@/shared/uow";
import { reasonsText, requireAcknowledged } from "@/shared/warnings";
import { monitoringBlockErrors, sortBoard, type ErOutcome, type MonitoringInput, type TriageLevel } from "../domain/types";
import type { EmergencyRepository, ErCaseRow } from "../repositories/emergency.repository";

type Repos = Pick<CoreRepositories, "audit" | "counters" | "idempotency"> & { emergency: EmergencyRepository };

/** A recorded time may be at most this far ahead of the server clock (clock drift between devices). */
const FUTURE_TOLERANCE_MS = 5 * 60_000;

/**
 * Emergency: care comes first. A case can start with an unknown patient and no
 * details at all; the patient record is completed or merged later and every
 * entry made meanwhile stays attached (merged ids are part of the history).
 */
export class EmergencyService {
  constructor(
    private readonly repos: Repos,
    private readonly uow: UnitOfWork<Repos & Record<string, unknown>>,
    private readonly opd: OpdService,
    private readonly patients: PatientService,
    private readonly ipd: IpdService,
    private readonly settings: SettingsService,
  ) {}

  async board(branchId?: string): Promise<ErCaseRow[]> {
    return sortBoard(await this.repos.emergency.openCases(branchId));
  }
  closedSince(since: Date) {
    return this.repos.emergency.closedSince(since);
  }
  async get(id: string): Promise<ErCaseRow> {
    const c = await this.repos.emergency.findCase(id);
    if (!c) throw new NotFoundError("emergencyCase");
    return c;
  }
  async forPatient(patientId: string) {
    return this.repos.emergency.casesForPatients(await this.patients.historyIds(patientId), 50);
  }

  async register(actor: Actor, input: { patientId?: string; gender: "MALE" | "FEMALE" | "OTHER" | "NOT_STATED"; approxAgeYears?: number; description?: string; complaint?: string; broughtBy?: string; idempotencyKey: string }): Promise<ErCaseRow> {
    let patientId = input.patientId;
    if (patientId) {
      const p = await this.patients.get(patientId);
      if (p.mergedIntoId) throw new BlockedError("PATIENT_MERGED", "v.patient.merged", "patientId");
    } else {
      // Separate step with its own idempotency key: a retry returns the same unknown patient.
      patientId = (await this.patients.registerUnknown(actor, { gender: input.gender, approxAgeYears: input.approxAgeYears, description: input.description, idempotencyKey: `${input.idempotencyKey}-p` })).id;
    }
    const pid = patientId;
    return this.uow.run(async (r) => {
      const claim = await r.idempotency.claim("er.register", input.idempotencyKey, actor.id);
      if (!claim.firstTime) {
        const prev = await r.emergency.findCase((claim.result as { id: string }).id);
        if (prev) return prev;
      }
      const enc = await this.opd.openEncounterInTx(r, actor, { patientId: pid, doctorId: null, type: "EMERGENCY" });
      const year = istDate().slice(0, 4);
      const number = `ER-${year}-${String(await r.counters.next("emergency", year)).padStart(5, "0")}`;
      const c = await r.emergency.createCase({ branchId: actor.branchId, number, patientId: pid, encounterId: enc.id, arrivedAt: new Date(), complaint: input.complaint ?? null, broughtBy: input.broughtBy ?? null }, actor.id);
      await r.idempotency.complete("er.register", input.idempotencyKey, { id: c.id });
      await r.audit.append(actor, { action: "er.register", entity: "EmergencyCase", entityId: c.id, after: { number, unknown: !input.patientId } });
      return c;
    });
  }

  async triage(actor: Actor, input: { caseId: string; version: number; level: TriageLevel }) {
    const c = await this.get(input.caseId);
    sameBranchOrNotFound(actor, c.branchId, "emergencyCase");
    if (c.status === "CLOSED") throw new BlockedError("ER_CLOSED", "v.er.closed");
    return this.uow.run(async (r) => {
      const updated = await r.emergency.updateCase(c.id, input.version, { triageLevel: input.level, triagedAt: new Date(), triagedBy: actor.id });
      await r.audit.append(actor, { action: "er.triage", entity: "EmergencyCase", entityId: c.id, before: { level: c.triageLevel }, after: { level: input.level } });
      return updated;
    });
  }

  async startTreatment(actor: Actor, input: { caseId: string; version: number }) {
    const c = await this.get(input.caseId);
    sameBranchOrNotFound(actor, c.branchId, "emergencyCase");
    if (c.status !== "WAITING") throw new BlockedError("ER_NOT_WAITING", "v.er.notWaiting");
    return this.uow.run(async (r) => {
      const updated = await r.emergency.updateCase(c.id, input.version, { status: "IN_TREATMENT" });
      await r.audit.append(actor, { action: "er.treatment.start", entity: "EmergencyCase", entityId: c.id });
      return updated;
    });
  }

  /** Close with an outcome. ADMITTED also admits the patient to the chosen bed (IPD rules apply). */
  async close(actor: Actor, input: { caseId: string; version: number; outcome: ErOutcome; note?: string; bedId?: string; idempotencyKey: string }) {
    const c = await this.get(input.caseId);
    sameBranchOrNotFound(actor, c.branchId, "emergencyCase");
    if (c.status === "CLOSED") throw new BlockedError("ER_CLOSED", "v.er.closed");
    let admissionId: string | null = null;
    if (input.outcome === "ADMITTED") {
      if (!input.bedId) throw new ValidationError({ bedId: ["v.er.bedNeeded"] });
      if (!actor.permissions.has("ipd.admit")) throw new ForbiddenError();
      admissionId = (await this.ipd.admit(actor, { patientId: c.patientId, bedId: input.bedId, reason: c.complaint ?? undefined, idempotencyKey: `${input.idempotencyKey}-adm` })).id;
    }
    return this.uow.run(async (r) => {
      const updated = await r.emergency.updateCase(c.id, input.version, { status: "CLOSED", outcome: input.outcome, outcomeNote: input.note ?? null, closedAt: new Date(), admissionId });
      await r.audit.append(actor, { action: "er.close", entity: "EmergencyCase", entityId: c.id, after: { outcome: input.outcome, admissionId } });
      return updated;
    });
  }

  // ---------- MLC ----------
  mlc(caseId: string) {
    return this.repos.emergency.mlcForCase(caseId);
  }

  async fileMlc(actor: Actor, input: { caseId: string; policeStation?: string; informedTo?: string; informedAt?: string; broughtBy?: string; incident: string; injuries: string }) {
    const c = await this.get(input.caseId);
    const informedAt = input.informedAt ? new Date(input.informedAt) : null;
    if (informedAt && informedAt.getTime() > Date.now() + FUTURE_TOLERANCE_MS) throw new ValidationError({ informedAt: ["v.date.future"] });
    return this.uow.run(async (r) => {
      const year = istDate().slice(0, 4);
      const mlcNumber = `MLC-${year}-${String(await r.counters.next("mlc", year)).padStart(5, "0")}`;
      const m = await r.emergency.fileMlc({
        caseId: c.id, patientId: c.patientId, mlcNumber, policeStation: input.policeStation ?? null, informedTo: input.informedTo ?? null, informedAt,
        broughtBy: input.broughtBy ?? c.broughtBy, incident: input.incident, injuries: input.injuries, filedBy: actor.id, filedAt: new Date(),
      });
      await r.audit.append(actor, { action: "er.mlc.file", entity: "EmergencyCase", entityId: c.id, after: { mlcNumber } });
      return { id: m.id, mlcNumber };
    });
  }

  async addMlcAddendum(actor: Actor, input: { caseId: string; note: string }) {
    const m = await this.repos.emergency.mlcForCase(input.caseId);
    if (!m) throw new NotFoundError("mlc");
    await this.uow.run(async (r) => {
      await r.emergency.addMlcAddendum(m.id, input.note, actor.id);
      await r.audit.append(actor, { action: "er.mlc.addendum", entity: "EmergencyCase", entityId: input.caseId });
    });
  }

  // ---------- monitoring chart (ER and ICU) ----------
  monitoring(encounterId: string, limit = 96) {
    return this.repos.emergency.monitoring(encounterId, limit);
  }

  async recordMonitoring(actor: Actor, input: MonitoringInput & { encounterId: string; recordedAt?: string; ventMode?: string; note?: string; acknowledgedWarnings: AcknowledgedWarning[] }) {
    const enc = await this.opd.encounter(input.encounterId);
    if (!enc) throw new NotFoundError("encounter");
    const recordedAt = input.recordedAt ? new Date(input.recordedAt) : new Date();
    const values: MonitoringInput = { pulse: input.pulse, systolic: input.systolic, diastolic: input.diastolic, spo2: input.spo2, respRate: input.respRate, temperatureC: input.temperatureC, gcs: input.gcs, fio2: input.fio2, intakeMl: input.intakeMl, outputMl: input.outputMl };
    const errors = monitoringBlockErrors(values);
    if (recordedAt.getTime() > Date.now() + FUTURE_TOLERANCE_MS) errors.recordedAt = ["v.date.future"];
    if (Object.keys(errors).length) throw new ValidationError(errors);
    const ranges = (await this.settings.get("clinical.ranges")).ranges;
    const acks = requireAcknowledged(vitalsWarnings({ pulse: values.pulse, systolic: values.systolic, diastolic: values.diastolic, spo2: values.spo2, respRate: values.respRate, temperatureC: values.temperatureC }, ranges), input.acknowledgedWarnings);
    return this.uow.run(async (r) => {
      const row = await r.emergency.addMonitoring({
        patientId: enc.patientId, encounterId: enc.id, recordedAt, pulse: values.pulse ?? null, systolic: values.systolic ?? null, diastolic: values.diastolic ?? null,
        spo2: values.spo2 ?? null, respRate: values.respRate ?? null, temperatureC: values.temperatureC ?? null, gcs: values.gcs ?? null, fio2: values.fio2 ?? null,
        ventMode: input.ventMode ?? null, intakeMl: values.intakeMl ?? null, outputMl: values.outputMl ?? null, note: input.note ?? null, recordedBy: actor.id,
      });
      if (acks.length) await r.audit.append(actor, { action: "icu.chart.warning", entity: "Encounter", entityId: enc.id, reason: reasonsText(acks) });
      return row;
    });
  }
}
