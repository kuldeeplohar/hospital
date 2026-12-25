import type { Actor } from "@/modules/core/domain/types";
import type { CoreRepositories } from "@/modules/core/repositories/core.repository";
import type { AppointmentRepository } from "@/modules/appointments/repositories/appointment.repository";
import type { AppointmentService } from "@/modules/appointments/services/appointment.service";
import type { ScheduleService } from "@/modules/schedule/services/schedule.service";
import type { SettingsService } from "@/modules/core/services/settings.service";
import type { Doctor } from "@/modules/schedule/domain/types";
import { istDate, type IsoDate } from "@/shared/dates";
import { BlockedError, NotFoundError, ValidationError, type AcknowledgedWarning } from "@/shared/errors";
import type { UnitOfWork } from "@/shared/uow";
import { reasonsText, requireAcknowledged } from "@/shared/warnings";
import { canMoveToken, sortQueue, tokenLabel, vitalsBlockErrors, vitalsWarnings, type Encounter, type QueueToken, type TokenPriority, type TokenStatus, type VitalsInput } from "../domain/types";
import type { OpdRepository } from "../repositories/opd.repository";

type Repos = Pick<CoreRepositories, "audit" | "counters" | "idempotency"> & { opd: OpdRepository; appointments: AppointmentRepository };

/** Port to billing: adds the consultation charge to a new encounter in the same transaction. */
export interface EncounterChargePort {
  onEncounterOpened(tx: unknown, encounter: Encounter, doctor: Doctor, actor: Actor): Promise<void>;
}

export class OpdService {
  private chargePort: EncounterChargePort | null = null;
  constructor(
    private readonly repos: Repos,
    private readonly uow: UnitOfWork<Repos & Record<string, unknown>>,
    private readonly schedule: ScheduleService,
    private readonly appointments: AppointmentService,
    private readonly settings: SettingsService,
  ) {}

  connectCharges(port: EncounterChargePort) {
    this.chargePort = port;
  }

  private async nextToken(r: Repos, doctor: Doctor, businessDate: IsoDate, priority: TokenPriority) {
    const n = await r.counters.next(`token:${doctor.id}`, businessDate);
    return { number: n, label: tokenLabel(n, priority) };
  }

  /** Walk-in and emergency patients get queue tokens; booked slots are not affected. */
  async createWalkInToken(actor: Actor, input: { patientId: string; doctorId: string; priority: TokenPriority; idempotencyKey: string }) {
    const doctor = await this.schedule.getDoctor(input.doctorId);
    if (!doctor.active) throw new BlockedError("DOCTOR_INACTIVE", "v.appointment.doctorInactive", "doctorId");
    const businessDate = istDate();
    return this.uow.run(async (r) => {
      const claim = await r.idempotency.claim("opd.token", input.idempotencyKey, actor.id);
      if (!claim.firstTime) {
        const prev = claim.result as { tokenId?: string } | null;
        const t = prev?.tokenId ? await r.opd.findToken(prev.tokenId) : null;
        if (t) return t;
        throw new BlockedError("DUPLICATE_SUBMIT", "errors.conflict");
      }
      const encounter = await r.opd.createEncounter(
        { branchId: actor.branchId, patientId: input.patientId, doctorId: doctor.id, appointmentId: null, type: input.priority === "EMERGENCY" ? "EMERGENCY" : "OPD", businessDate },
        actor.id,
      );
      const { number, label } = await this.nextToken(r, doctor, businessDate, input.priority);
      const token = await r.opd.createToken(
        { branchId: actor.branchId, doctorId: doctor.id, businessDate, number, label, patientId: input.patientId, appointmentId: null, encounterId: encounter.id, priority: input.priority, room: doctor.room },
        actor.id,
      );
      await this.chargePort?.onEncounterOpened(r, encounter, doctor, actor);
      await r.idempotency.complete("opd.token", input.idempotencyKey, { tokenId: token.id });
      await r.audit.append(actor, { action: "opd.token.create", entity: "QueueToken", entityId: token.id, after: { label, priority: input.priority, doctorId: doctor.id } });
      return token;
    });
  }

  /** Booked patient arrives: appointment CHECKED_IN, encounter opened, token issued. */
  async checkIn(actor: Actor, input: { appointmentId: string; version: number }) {
    const appt = await this.appointments.get(input.appointmentId);
    if (!appt) throw new NotFoundError("appointment");
    if (!appt.patientId) throw new BlockedError("NO_PATIENT", "v.appointment.noPatient");
    if (appt.businessDate !== istDate()) throw new BlockedError("NOT_TODAY", "v.appointment.notToday");
    const doctor = await this.schedule.getDoctor(appt.doctorId);
    return this.uow.run(async (r) => {
      const encounter = await r.opd.createEncounter(
        { branchId: appt.branchId, patientId: appt.patientId!, doctorId: appt.doctorId, appointmentId: appt.id, type: "OPD", businessDate: appt.businessDate },
        actor.id,
      );
      await this.appointments.inTx(r).changeStatus(actor, { appointmentId: appt.id, version: input.version, to: "CHECKED_IN", encounterId: encounter.id });
      const { number, label } = await this.nextToken(r, doctor, appt.businessDate, "NORMAL");
      const token = await r.opd.createToken(
        { branchId: appt.branchId, doctorId: doctor.id, businessDate: appt.businessDate, number, label, patientId: appt.patientId!, appointmentId: appt.id, encounterId: encounter.id, priority: "NORMAL", room: doctor.room },
        actor.id,
      );
      await this.chargePort?.onEncounterOpened(r, encounter, doctor, actor);
      await r.audit.append(actor, { action: "opd.checkin", entity: "Appointment", entityId: appt.id, after: { token: label } });
      return token;
    });
  }

  /** Moves a token through the queue; keeps the linked appointment in step. */
  async moveToken(actor: Actor, input: { tokenId: string; version: number; to: TokenStatus; reason?: string }) {
    return this.uow.run(async (r) => {
      const token = await r.opd.findToken(input.tokenId);
      if (!token) throw new NotFoundError("token");
      if (!canMoveToken(token.status, input.to)) throw new BlockedError("INVALID_TRANSITION", "v.token.invalidTransition", undefined, { from: token.status, to: input.to });
      const after = await r.opd.moveToken(token.id, input.version, token.status, input.to);
      if (token.appointmentId && (input.to === "IN_CONSULTATION" || input.to === "DONE")) {
        const appt = await r.appointments.findById(token.appointmentId);
        const target = input.to === "IN_CONSULTATION" ? "IN_CONSULTATION" : "COMPLETED";
        if (appt && appt.status !== target) {
          if (target === "COMPLETED" && appt.status === "CHECKED_IN") {
            const mid = await this.appointments.inTx(r).changeStatus(actor, { appointmentId: appt.id, version: appt.version, to: "IN_CONSULTATION" });
            await this.appointments.inTx(r).changeStatus(actor, { appointmentId: appt.id, version: mid.version, to: "COMPLETED" });
          } else {
            await this.appointments.inTx(r).changeStatus(actor, { appointmentId: appt.id, version: appt.version, to: target });
          }
        }
      }
      await r.audit.append(actor, { action: `opd.token.${input.to.toLowerCase()}`, entity: "QueueToken", entityId: token.id, before: { status: token.status }, after: { status: input.to }, reason: input.reason ?? null });
      return after;
    });
  }

  async queue(params: { businessDate?: IsoDate; doctorId?: string; includeDone?: boolean; branchId?: string } = {}) {
    return sortQueue(await this.repos.opd.queue({ businessDate: params.businessDate ?? istDate(), doctorId: params.doctorId, includeDone: params.includeDone, branchId: params.branchId }));
  }

  /** TV display: token, room and doctor only. Never the patient's full name or illness. */
  async displayBoard(businessDate: IsoDate = istDate()) {
    const rows = sortQueue(await this.repos.opd.queue({ businessDate }));
    const byDoctor = new Map<string, { doctor: string; room: string | null; now: string[]; next: string[] }>();
    for (const r of rows) {
      const entry = byDoctor.get(r.doctorId) ?? { doctor: r.doctorName, room: r.room, now: [], next: [] };
      if (r.status === "CALLED" || r.status === "IN_CONSULTATION") entry.now.push(r.label);
      else if (r.status === "WAITING" && entry.next.length < 5) entry.next.push(r.label);
      byDoctor.set(r.doctorId, entry);
    }
    return [...byDoctor.values()];
  }

  /** Opens a visit without a token (pharmacy counter, lab walk-in) inside the caller's transaction. */
  async openEncounterInTx(tx: unknown, actor: Actor, input: { patientId: string; doctorId?: string | null; type?: "OPD" | "IPD" | "EMERGENCY" }): Promise<Encounter> {
    const r = tx as Repos;
    const enc = await r.opd.createEncounter({ branchId: actor.branchId, patientId: input.patientId, doctorId: input.doctorId ?? null, appointmentId: null, type: input.type ?? "OPD", businessDate: istDate() }, actor.id);
    await r.audit.append(actor, { action: "encounter.open", entity: "Encounter", entityId: enc.id, after: { type: enc.type } });
    return enc;
  }

  encounter(id: string) {
    return this.repos.opd.findEncounter(id);
  }

  tokenForEncounter(encounterId: string): Promise<QueueToken | null> {
    return this.repos.opd.tokenForEncounter(encounterId);
  }

  async recordVitals(actor: Actor, input: VitalsInput & { patientId: string; encounterId?: string; recordedAt?: string; acknowledgedWarnings: AcknowledgedWarning[] }) {
    const { patientId, encounterId, recordedAt, acknowledgedWarnings, ...values } = input;
    const block = vitalsBlockErrors(values);
    if (Object.keys(block).length) throw new ValidationError(block);
    const at = recordedAt ? new Date(recordedAt) : new Date();
    if (at.getTime() > Date.now() + 60_000) throw new ValidationError({ recordedAt: ["v.time.future"] });
    const ranges = (await this.settings.get("clinical.ranges")).ranges;
    const acks = requireAcknowledged(vitalsWarnings(values, ranges), acknowledgedWarnings);
    return this.uow.run(async (r) => {
      if (encounterId) {
        const enc = await r.opd.findEncounter(encounterId);
        if (!enc || enc.patientId !== patientId) throw new NotFoundError("encounter");
      }
      const v = await r.opd.addVitals({ ...values, branchId: actor.branchId, patientId, encounterId: encounterId ?? null, recordedAt: at, warningNotes: acks.length ? acks : null }, actor.id);
      await r.audit.append(actor, { action: "vitals.record", entity: "Patient", entityId: patientId, after: { vitalsId: v.id }, reason: reasonsText(acks) });
      return v;
    });
  }

  vitalsForPatient(patientIds: string[], limit = 20) {
    return this.repos.opd.vitalsForPatient(patientIds, limit);
  }

  encountersForPatient(patientIds: string[], limit = 20) {
    return this.repos.opd.encountersForPatient(patientIds, limit);
  }

  closeEncounter(id: string) {
    return this.repos.opd.closeEncounter(id);
  }
}
