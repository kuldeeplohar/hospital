import { randomUUID } from "node:crypto";
import type { BillingRepository } from "@/modules/billing/repositories/billing.repository";
import type { BillingService } from "@/modules/billing/services/billing.service";
import type { Actor } from "@/modules/core/domain/types";
import type { CoreRepositories } from "@/modules/core/repositories/core.repository";
import type { SettingsService } from "@/modules/core/services/settings.service";
import type { IpdRepository } from "@/modules/ipd/repositories/ipd.repository";
import type { OpdService } from "@/modules/opd/services/opd.service";
import type { PatientService } from "@/modules/patients/services/patient.service";
import type { ScheduleService } from "@/modules/schedule/services/schedule.service";
import { addDays, istDate, istToUtc, type IsoDate } from "@/shared/dates";
import { BlockedError, ForbiddenError, NotFoundError, ValidationError, type AcknowledgedWarning, type Warning } from "@/shared/errors";
import type { UnitOfWork } from "@/shared/uow";
import { reasonsText, requireAcknowledged } from "@/shared/warnings";
import { CHECKLIST, parseChecklist, phaseComplete, readyToStart, type ChecklistPhase } from "../domain/types";
import type { OtRepository, SurgeryRow } from "../repositories/ot.repository";

type Repos = Pick<CoreRepositories, "audit" | "counters" | "idempotency"> & { ot: OtRepository; ipd: Pick<IpdRepository, "admissionsForPatient"> };

/** An emergency surgery may be entered up to this long after it started. */
const EMERGENCY_BACKDATE_MS = 6 * 60 * 60_000;

/**
 * Operation theatre. Room, surgeon and anaesthetist double booking is refused
 * by database exclusion constraints. Starting needs sign-in and time-out
 * checklists; for an emergency an authorised doctor may override with a
 * recorded reason. Missing consent is a warning only that doctor may accept.
 */
export class OtService {
  constructor(
    private readonly repos: Repos,
    private readonly uow: UnitOfWork<Repos & { billing: BillingRepository } & Record<string, unknown>>,
    private readonly billing: BillingService,
    private readonly opd: OpdService,
    private readonly patients: PatientService,
    private readonly schedule: ScheduleService,
    private readonly settings: SettingsService,
  ) {}

  rooms() {
    return this.repos.ot.rooms();
  }
  async createRoom(actor: Actor, input: { name: string }) {
    return this.uow.run(async (r) => {
      const room = await r.ot.createRoom({ branchId: actor.branchId, name: input.name }, actor.id);
      await r.audit.append(actor, { action: "ot.room.create", entity: "OtRoom", entityId: room.id, after: { name: input.name } });
      return room;
    });
  }
  day(date: IsoDate) {
    return this.repos.ot.between(istToUtc(date, 0), istToUtc(addDays(date, 1), 0));
  }
  async get(id: string): Promise<SurgeryRow> {
    const s = await this.repos.ot.findSurgery(id);
    if (!s) throw new NotFoundError("surgery");
    return s;
  }
  async forPatient(patientId: string) {
    return this.repos.ot.forPatients(await this.patients.historyIds(patientId));
  }

  async scheduleSurgery(actor: Actor, input: { patientId: string; roomId: string; surgeonId: string; anaesthetistId?: string; procedure: string; anaesthesiaType?: string; emergency: boolean; start: string; durationMinutes: number; charge?: number; idempotencyKey: string }) {
    const start = new Date(input.start);
    const end = new Date(start.getTime() + input.durationMinutes * 60_000);
    const errors: Record<string, string[]> = {};
    const earliest = Date.now() - (input.emergency ? EMERGENCY_BACKDATE_MS : 5 * 60_000);
    if (start.getTime() < earliest) errors.start = ["v.ot.pastStart"];
    if (input.anaesthetistId && input.anaesthetistId === input.surgeonId) errors.anaesthetistId = ["v.ot.sameDoctor"];
    if (Object.keys(errors).length) throw new ValidationError(errors);
    const room = await this.repos.ot.findRoom(input.roomId);
    if (!room || !room.active) throw new BlockedError("OT_ROOM_INACTIVE", "v.ot.roomInactive", "roomId");
    for (const [field, id] of [["surgeonId", input.surgeonId], ["anaesthetistId", input.anaesthetistId]] as const) {
      if (!id) continue;
      const doc = await this.schedule.getDoctor(id).catch(() => null);
      if (!doc || !doc.active) throw new BlockedError("DOCTOR_INACTIVE", "v.appointment.doctorInactive", field);
    }
    const patient = await this.patients.get(input.patientId);
    if (patient.mergedIntoId) throw new BlockedError("PATIENT_MERGED", "v.patient.merged", "patientId");
    return this.uow.run(async (r) => {
      const claim = await r.idempotency.claim("ot.schedule", input.idempotencyKey, actor.id);
      if (!claim.firstTime) {
        const prev = await r.ot.findSurgery((claim.result as { id: string }).id);
        if (prev) return prev;
      }
      // Admitted patients: OT charges join the admission's encounter and its final bill.
      const active = (await r.ipd.admissionsForPatient([input.patientId])).find((a) => a.status === "ADMITTED");
      const encounterId = active ? active.encounterId : (await this.opd.openEncounterInTx(r, actor, { patientId: input.patientId, doctorId: input.surgeonId, type: "OPD" })).id;
      const year = istDate().slice(0, 4);
      const number = `OT-${year}-${String(await r.counters.next("surgery", year)).padStart(5, "0")}`;
      const s = await r.ot.createSurgery({
        branchId: actor.branchId, number, patientId: input.patientId, encounterId, roomId: input.roomId, surgeonId: input.surgeonId, anaesthetistId: input.anaesthetistId ?? null,
        procedure: input.procedure, anaesthesiaType: input.anaesthesiaType ?? null, emergency: input.emergency, scheduledStart: start, scheduledEnd: end, chargePaise: input.charge ?? 0,
      }, actor.id);
      await r.idempotency.complete("ot.schedule", input.idempotencyKey, { id: s.id });
      await r.audit.append(actor, { action: "ot.schedule", entity: "Surgery", entityId: s.id, after: { number, room: room.name, emergency: input.emergency } });
      return s;
    });
  }

  async cancel(actor: Actor, input: { surgeryId: string; version: number; reason: string }) {
    const s = await this.get(input.surgeryId);
    if (s.status !== "SCHEDULED") throw new BlockedError("OT_NOT_SCHEDULED", "v.ot.notScheduled");
    return this.uow.run(async (r) => {
      const u = await r.ot.updateSurgery(s.id, input.version, { status: "CANCELLED", cancelReason: input.reason });
      await r.audit.append(actor, { action: "ot.cancel", entity: "Surgery", entityId: s.id, reason: input.reason });
      return u;
    });
  }

  async recordConsent(actor: Actor, input: { surgeryId: string; version: number; consentBy: string; relation: string; witness?: string }) {
    const s = await this.get(input.surgeryId);
    if (s.status !== "SCHEDULED" && s.status !== "IN_PROGRESS") throw new BlockedError("OT_CLOSED", "v.ot.closed");
    const text = await this.settings.get("ot.consent");
    return this.uow.run(async (r) => {
      const u = await r.ot.updateSurgery(s.id, input.version, { consentAt: new Date(), consentBy: input.consentBy, consentRelation: input.relation, consentWitness: input.witness ?? null, consentTextVersion: text.version, consentRecordedBy: actor.id });
      await r.audit.append(actor, { action: "ot.consent", entity: "Surgery", entityId: s.id, after: { relation: input.relation, textVersion: text.version } });
      return u;
    });
  }

  async updateChecklist(actor: Actor, input: { surgeryId: string; version: number; phase: ChecklistPhase; items: Record<string, boolean> }) {
    const s = await this.get(input.surgeryId);
    if (s.status === "COMPLETED" || s.status === "CANCELLED") throw new BlockedError("OT_CLOSED", "v.ot.closed");
    const unknown = Object.keys(input.items).filter((k) => !(CHECKLIST[input.phase] as readonly string[]).includes(k));
    if (unknown.length) throw new ValidationError({ items: ["v.unknownField"] });
    const state = parseChecklist(s.checklist);
    const items = Object.fromEntries(CHECKLIST[input.phase].map((k) => [k, input.items[k] === true]));
    state[input.phase] = { items, by: actor.id, at: new Date().toISOString() };
    return this.uow.run(async (r) => {
      const u = await r.ot.updateSurgery(s.id, input.version, { checklist: state });
      await r.audit.append(actor, { action: "ot.checklist", entity: "Surgery", entityId: s.id, after: { phase: input.phase, complete: phaseComplete(state, input.phase) } });
      return u;
    });
  }

  async start(actor: Actor, input: { surgeryId: string; version: number; overrideReason?: string; acknowledgedWarnings: AcknowledgedWarning[] }) {
    const s = await this.get(input.surgeryId);
    if (s.status !== "SCHEDULED") throw new BlockedError("OT_NOT_SCHEDULED", "v.ot.notScheduled");
    const canOverride = actor.permissions.has("ot.emergency-override");
    const checklistOk = readyToStart(parseChecklist(s.checklist));
    let overrideReason: string | null = null;
    if (!checklistOk) {
      const reason = input.overrideReason?.trim() ?? "";
      if (!s.emergency || !canOverride) throw new BlockedError("OT_CHECKLIST_INCOMPLETE", "v.ot.checklistIncomplete");
      if (reason.length < 3) throw new ValidationError({ overrideReason: ["v.reason.required"] });
      overrideReason = reason;
    }
    const warnings: Warning[] = s.consentAt ? [] : [{ code: "NO_CONSENT", message: "w.ot.noConsent" }];
    if (warnings.length && !canOverride) throw new BlockedError("OT_CONSENT_NEEDED", "v.ot.consentNeeded");
    const acks = requireAcknowledged(warnings, input.acknowledgedWarnings);
    return this.uow.run(async (r) => {
      const u = await r.ot.updateSurgery(s.id, input.version, { status: "IN_PROGRESS", startedAt: new Date(), ...(overrideReason ? { overrideReason, overrideBy: actor.id } : {}) });
      await r.audit.append(actor, { action: overrideReason ? "ot.start.override" : "ot.start", entity: "Surgery", entityId: s.id, reason: [overrideReason, reasonsText(acks)].filter(Boolean).join("; ") || null });
      return u;
    });
  }

  async addConsumable(actor: Actor, input: { surgeryId: string; itemName: string; quantity: number; unitPrice: number }) {
    const s = await this.get(input.surgeryId);
    if (s.status !== "IN_PROGRESS" && s.status !== "COMPLETED") throw new BlockedError("OT_NOT_STARTED", "v.ot.notStarted");
    await this.uow.run(async (r) => {
      const charge = await this.billing.addChargeInTx(r, actor, {
        encounterId: s.encounterId, patientId: s.patientId, category: "OT", description: `${s.number}: ${input.itemName}`, quantity: input.quantity,
        unitPricePaise: input.unitPrice, sourceType: "ot.consumable", sourceId: randomUUID(),
      });
      await r.ot.addConsumable({ surgeryId: s.id, itemName: input.itemName, quantity: input.quantity, unitPricePaise: input.unitPrice, chargeId: charge.id }, actor.id);
      await r.audit.append(actor, { action: "ot.consumable", entity: "Surgery", entityId: s.id, after: { item: input.itemName, quantity: input.quantity } });
    });
  }

  async saveNote(actor: Actor, input: { surgeryId: string; version: number; note: string }) {
    const s = await this.get(input.surgeryId);
    if (s.noteSignedAt) throw new BlockedError("OT_NOTE_SIGNED", "v.ot.noteSigned");
    if (s.status === "SCHEDULED" || s.status === "CANCELLED") throw new BlockedError("OT_NOT_STARTED", "v.ot.notStarted");
    return this.uow.run(async (r) => {
      const u = await r.ot.updateSurgery(s.id, input.version, { operativeNote: input.note });
      await r.audit.append(actor, { action: "ot.note.save", entity: "Surgery", entityId: s.id });
      return u;
    });
  }

  async signNote(actor: Actor, input: { surgeryId: string; version: number }) {
    const s = await this.get(input.surgeryId);
    if (!actor.permissions.has("prescription.sign")) throw new ForbiddenError();
    if (s.noteSignedAt) throw new BlockedError("OT_NOTE_SIGNED", "v.ot.noteSigned");
    if (!s.operativeNote || s.operativeNote.trim().length < 3) throw new ValidationError({ note: ["v.required"] });
    return this.uow.run(async (r) => {
      const u = await r.ot.updateSurgery(s.id, input.version, { noteSignedAt: new Date(), noteSignedBy: actor.id });
      await r.audit.append(actor, { action: "ot.note.sign", entity: "Surgery", entityId: s.id });
      return u;
    });
  }

  /** Finish: sign-out checklist must be complete. Posts the surgery charge to the encounter. */
  async complete(actor: Actor, input: { surgeryId: string; version: number }) {
    const s = await this.get(input.surgeryId);
    if (s.status !== "IN_PROGRESS") throw new BlockedError("OT_NOT_STARTED", "v.ot.notStarted");
    if (!phaseComplete(parseChecklist(s.checklist), "signOut")) throw new BlockedError("OT_SIGNOUT_INCOMPLETE", "v.ot.signOutIncomplete");
    return this.uow.run(async (r) => {
      if (s.chargePaise > 0) {
        await this.billing.addChargeInTx(r, actor, {
          encounterId: s.encounterId, patientId: s.patientId, category: "OT", description: `${s.number}: ${s.procedure}`, quantity: 1, unitPricePaise: s.chargePaise,
          sourceType: "ot.surgery", sourceId: s.id,
        });
      }
      const u = await r.ot.updateSurgery(s.id, input.version, { status: "COMPLETED", endedAt: new Date() });
      await r.audit.append(actor, { action: "ot.complete", entity: "Surgery", entityId: s.id });
      return u;
    });
  }
}
