import type { BillingService } from "@/modules/billing/services/billing.service";
import type { Actor } from "@/modules/core/domain/types";
import type { CoreRepositories } from "@/modules/core/repositories/core.repository";
import type { IpdRepository } from "@/modules/ipd/repositories/ipd.repository";
import type { OpdService } from "@/modules/opd/services/opd.service";
import type { PatientService } from "@/modules/patients/services/patient.service";
import { istDate, type IsoDate } from "@/shared/dates";
import { BlockedError, NotFoundError, ValidationError, type AcknowledgedWarning, type Warning } from "@/shared/errors";
import type { UnitOfWork } from "@/shared/uow";
import { reasonsText, requireAcknowledged } from "@/shared/warnings";
import { nextServiceOn, serviceStatus } from "../domain/types";
import type { StoreRepository } from "../repositories/store.repository";

type Repos = Pick<CoreRepositories, "audit" | "counters" | "idempotency"> & { store: StoreRepository; ipd: Pick<IpdRepository, "admissionsForPatient" | "findAdmission"> };

const year = () => istDate().slice(0, 4);

/** Blood bank, ambulance, diet and equipment service. */
export class StoreService {
  constructor(
    private readonly repos: Repos,
    private readonly uow: UnitOfWork<Repos & Record<string, unknown>>,
    private readonly billing: BillingService,
    private readonly opd: OpdService,
    private readonly patients: PatientService,
  ) {}

  /** Charges go to the patient's running admission; otherwise to a new visit (encounter). */
  private async encounterFor(r: Repos, actor: Actor, patientId: string): Promise<string> {
    const active = (await r.ipd.admissionsForPatient([patientId])).find((a) => a.status === "ADMITTED");
    if (active) return active.encounterId;
    return (await this.opd.openEncounterInTx(r, actor, { patientId, doctorId: null, type: "OPD" })).id;
  }

  // ---------- blood bank ----------
  bloodStock() {
    return this.repos.store.bloodStock();
  }

  async addBloodUnit(actor: Actor, input: { unitNumber: string; bloodGroup: string; component: string; volumeMl?: number; source?: string; collectedOn: IsoDate; expiresOn: IsoDate }) {
    const errors: Record<string, string[]> = {};
    if (input.collectedOn > istDate()) errors.collectedOn = ["v.date.future"];
    if (input.expiresOn < input.collectedOn) errors.expiresOn = ["v.store.expiryBeforeCollection"];
    if (Object.keys(errors).length) throw new ValidationError(errors);
    return this.uow.run(async (r) => {
      const u = await r.store.addBloodUnit({ ...input, volumeMl: input.volumeMl ?? null, source: input.source ?? null }, actor.id);
      await r.audit.append(actor, { action: "blood.unit.add", entity: "BloodUnit", entityId: u.id, after: { unit: u.unitNumber, group: u.bloodGroup, component: u.component } });
      return u;
    });
  }

  /**
   * Block: unit not in stock, expired, or crossmatch not compatible.
   * Warn: patient's recorded blood group differs from the unit's.
   */
  async issueBlood(actor: Actor, input: { unitId: string; version: number; patientId: string; crossmatch: "COMPATIBLE" | "INCOMPATIBLE"; charge?: number; acknowledgedWarnings: AcknowledgedWarning[] }) {
    const unit = await this.repos.store.findBloodUnit(input.unitId);
    if (!unit) throw new NotFoundError("bloodUnit");
    if (unit.status !== "AVAILABLE" && unit.status !== "RESERVED") throw new BlockedError("BLOOD_NOT_IN_STOCK", "v.store.notInStock");
    if (unit.expiresOn < istDate()) throw new BlockedError("BLOOD_EXPIRED", "v.store.expired");
    if (input.crossmatch !== "COMPATIBLE") throw new BlockedError("BLOOD_INCOMPATIBLE", "v.store.notCompatible", "crossmatch");
    const patient = await this.patients.get(input.patientId);
    if (patient.mergedIntoId) throw new BlockedError("PATIENT_MERGED", "v.patient.merged", "patientId");
    const warnings: Warning[] = patient.bloodGroup && patient.bloodGroup !== unit.bloodGroup ? [{ code: "BLOOD_GROUP_DIFFERS", message: "w.store.groupDiffers", params: { patient: patient.bloodGroup, unit: unit.bloodGroup } }] : [];
    const acks = requireAcknowledged(warnings, input.acknowledgedWarnings);
    return this.uow.run(async (r) => {
      const issued = await r.store.updateBloodUnit(unit.id, input.version, { status: "ISSUED", patientId: patient.id, crossmatch: "COMPATIBLE", issuedAt: new Date(), issuedBy: actor.id });
      if (input.charge && input.charge > 0) {
        const encounterId = await this.encounterFor(r, actor, patient.id);
        await this.billing.addChargeInTx(r, actor, { encounterId, patientId: patient.id, category: "OTHER", description: `Blood ${unit.component} ${unit.bloodGroup} (${unit.unitNumber})`, quantity: 1, unitPricePaise: input.charge, sourceType: "blood.issue", sourceId: unit.id });
      }
      await r.audit.append(actor, { action: "blood.unit.issue", entity: "BloodUnit", entityId: unit.id, after: { patientId: patient.id }, reason: reasonsText(acks) });
      return issued;
    });
  }

  async discardBlood(actor: Actor, input: { unitId: string; version: number; reason: string }) {
    const unit = await this.repos.store.findBloodUnit(input.unitId);
    if (!unit) throw new NotFoundError("bloodUnit");
    if (unit.status === "ISSUED" || unit.status === "DISCARDED") throw new BlockedError("BLOOD_NOT_IN_STOCK", "v.store.notInStock");
    return this.uow.run(async (r) => {
      const u = await r.store.updateBloodUnit(unit.id, input.version, { status: "DISCARDED", discardReason: input.reason });
      await r.audit.append(actor, { action: "blood.unit.discard", entity: "BloodUnit", entityId: unit.id, reason: input.reason });
      return u;
    });
  }

  // ---------- ambulance ----------
  ambulances() {
    return this.repos.store.ambulances();
  }
  trips(limit = 50) {
    return this.repos.store.trips(limit);
  }
  async addAmbulance(actor: Actor, input: { regNumber: string; kind: string }) {
    return this.uow.run(async (r) => {
      const a = await r.store.addAmbulance(input, actor.id);
      await r.audit.append(actor, { action: "ambulance.add", entity: "Ambulance", entityId: a.id, after: input });
      return a;
    });
  }

  /** Block: vehicle inactive or already on a trip (database unique index). */
  async dispatch(actor: Actor, input: { ambulanceId: string; patientId?: string; callerName?: string; callerPhone?: string; pickup: string; dropAt: string; driverName?: string; idempotencyKey: string }) {
    const amb = await this.repos.store.findAmbulance(input.ambulanceId);
    if (!amb || !amb.active) throw new BlockedError("AMBULANCE_INACTIVE", "v.store.ambulanceInactive", "ambulanceId");
    if (input.patientId) await this.patients.get(input.patientId);
    return this.uow.run(async (r) => {
      const claim = await r.idempotency.claim("ambulance.dispatch", input.idempotencyKey, actor.id);
      if (!claim.firstTime) {
        const prev = await r.store.findTrip((claim.result as { id: string }).id);
        if (prev) return prev;
      }
      const number = `AMB-${year()}-${String(await r.counters.next("ambulance", year())).padStart(5, "0")}`;
      const trip = await r.store.createTrip({
        number, ambulanceId: amb.id, patientId: input.patientId ?? null, callerName: input.callerName ?? null, callerPhone: input.callerPhone ?? null, pickup: input.pickup,
        dropAt: input.dropAt, driverName: input.driverName ?? null, dispatchedAt: new Date(),
      }, actor.id);
      await r.idempotency.complete("ambulance.dispatch", input.idempotencyKey, { id: trip.id });
      await r.audit.append(actor, { action: "ambulance.dispatch", entity: "AmbulanceTrip", entityId: trip.id, after: { number, vehicle: amb.regNumber } });
      return trip;
    });
  }

  async completeTrip(actor: Actor, input: { tripId: string; version: number; distanceKm?: number; charge?: number }) {
    const trip = await this.repos.store.findTrip(input.tripId);
    if (!trip) throw new NotFoundError("trip");
    if (trip.status !== "DISPATCHED") throw new BlockedError("TRIP_CLOSED", "v.store.tripClosed");
    return this.uow.run(async (r) => {
      let chargeId: string | null = null;
      if (trip.patientId && input.charge && input.charge > 0) {
        const encounterId = await this.encounterFor(r, actor, trip.patientId);
        chargeId = (await this.billing.addChargeInTx(r, actor, { encounterId, patientId: trip.patientId, category: "OTHER", description: `Ambulance ${trip.number}`, quantity: 1, unitPricePaise: input.charge, sourceType: "ambulance.trip", sourceId: trip.id })).id;
      }
      const u = await r.store.updateTrip(trip.id, input.version, { status: "COMPLETED", completedAt: new Date(), distanceKm: input.distanceKm ?? null, chargePaise: input.charge ?? 0, chargeId });
      await r.audit.append(actor, { action: "ambulance.complete", entity: "AmbulanceTrip", entityId: trip.id, after: { distanceKm: input.distanceKm, charge: input.charge } });
      return u;
    });
  }

  async cancelTrip(actor: Actor, input: { tripId: string; version: number; reason: string }) {
    const trip = await this.repos.store.findTrip(input.tripId);
    if (!trip) throw new NotFoundError("trip");
    if (trip.status !== "DISPATCHED") throw new BlockedError("TRIP_CLOSED", "v.store.tripClosed");
    return this.uow.run(async (r) => {
      const u = await r.store.updateTrip(trip.id, input.version, { status: "CANCELLED", completedAt: new Date() });
      await r.audit.append(actor, { action: "ambulance.cancel", entity: "AmbulanceTrip", entityId: trip.id, reason: input.reason });
      return u;
    });
  }

  // ---------- diet ----------
  activeDiets(admissionIds: string[]) {
    return this.repos.store.activeDiet(admissionIds);
  }
  dietHistory(admissionId: string) {
    return this.repos.store.dietHistory(admissionId);
  }
  async setDiet(actor: Actor, input: { admissionId: string; dietType: string; notes?: string }) {
    const adm = await this.repos.ipd.findAdmission(input.admissionId);
    if (!adm) throw new NotFoundError("admission");
    if (adm.status !== "ADMITTED") throw new BlockedError("NOT_ADMITTED", "v.ipd.notAdmitted");
    return this.uow.run(async (r) => {
      const d = await r.store.replaceDiet({ admissionId: adm.id, dietType: input.dietType, notes: input.notes ?? null, at: new Date() }, actor.id);
      await r.audit.append(actor, { action: "diet.order", entity: "Admission", entityId: adm.id, after: { diet: input.dietType } });
      return d;
    });
  }

  // ---------- equipment ----------
  equipment() {
    return this.repos.store.equipment();
  }
  serviceLogs(equipmentId: string) {
    return this.repos.store.serviceLogs(equipmentId);
  }

  async addEquipment(actor: Actor, input: { assetTag: string; name: string; location?: string; serviceIntervalDays: number; lastServiceOn?: IsoDate }) {
    const today = istDate();
    if (input.lastServiceOn && input.lastServiceOn > today) throw new ValidationError({ lastServiceOn: ["v.date.future"] });
    const next = nextServiceOn(input.lastServiceOn ?? today, input.serviceIntervalDays);
    return this.uow.run(async (r) => {
      const created = await r.store.addEquipment({ assetTag: input.assetTag, name: input.name, location: input.location ?? null, serviceIntervalDays: input.serviceIntervalDays, lastServiceOn: input.lastServiceOn ?? null, nextServiceOn: next }, actor.id);
      const status = serviceStatus(next, today);
      const e = status === "OK" ? created : await r.store.updateEquipment(created.id, created.version, { status });
      await r.audit.append(actor, { action: "equipment.add", entity: "Equipment", entityId: e.id, after: { assetTag: e.assetTag } });
      return e;
    });
  }

  async recordService(actor: Actor, input: { equipmentId: string; servicedOn: IsoDate; vendor?: string; notes?: string; cost: number }) {
    const e = await this.repos.store.findEquipment(input.equipmentId);
    if (!e) throw new NotFoundError("equipment");
    const today = istDate();
    if (input.servicedOn > today) throw new ValidationError({ servicedOn: ["v.date.future"] });
    if (e.lastServiceOn && input.servicedOn < e.lastServiceOn) throw new ValidationError({ servicedOn: ["v.store.serviceBeforeLast"] });
    const next = nextServiceOn(input.servicedOn, e.serviceIntervalDays);
    return this.uow.run(async (r) => {
      await r.store.addServiceLog({ equipmentId: e.id, servicedOn: input.servicedOn, vendor: input.vendor ?? null, notes: input.notes ?? null, costPaise: input.cost }, actor.id);
      const u = await r.store.updateEquipment(e.id, e.version, { lastServiceOn: input.servicedOn, nextServiceOn: next, status: serviceStatus(next, today) });
      await r.audit.append(actor, { action: "equipment.service", entity: "Equipment", entityId: e.id, after: { servicedOn: input.servicedOn, next } });
      return u;
    });
  }

  async setOutOfOrder(actor: Actor, input: { equipmentId: string; version: number; outOfOrder: boolean; reason: string }) {
    const e = await this.repos.store.findEquipment(input.equipmentId);
    if (!e) throw new NotFoundError("equipment");
    const status = input.outOfOrder ? "OUT_OF_ORDER" : serviceStatus(e.nextServiceOn, istDate());
    return this.uow.run(async (r) => {
      const u = await r.store.updateEquipment(e.id, input.version, { status });
      await r.audit.append(actor, { action: "equipment.status", entity: "Equipment", entityId: e.id, before: { status: e.status }, after: { status }, reason: input.reason });
      return u;
    });
  }

  /** Daily job: flags equipment due within the window or overdue. Safe to run many times. */
  async flagServiceDue(actor: Actor, today: IsoDate = istDate()): Promise<number> {
    let changed = 0;
    for (const e of await this.repos.store.equipment()) {
      if (!e.active || e.status === "OUT_OF_ORDER") continue;
      const status = serviceStatus(e.nextServiceOn, today);
      if (status === e.status) continue;
      await this.uow.run(async (r) => {
        await r.store.updateEquipment(e.id, null, { status });
        await r.audit.append(actor, { action: "equipment.service-due", entity: "Equipment", entityId: e.id, before: { status: e.status }, after: { status } });
      });
      changed++;
    }
    return changed;
  }
}
