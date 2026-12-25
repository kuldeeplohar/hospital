import { sameBranchOrNotFound, type Actor } from "@/modules/core/domain/types";
import type { CoreRepositories } from "@/modules/core/repositories/core.repository";
import type { BillingRepository } from "@/modules/billing/repositories/billing.repository";
import type { BillingService } from "@/modules/billing/services/billing.service";
import type { LabService } from "@/modules/lab/services/lab.service";
import type { OpdService } from "@/modules/opd/services/opd.service";
import type { PatientService } from "@/modules/patients/services/patient.service";
import { istDate } from "@/shared/dates";
import { BlockedError, ForbiddenError, NotFoundError, ValidationError, type AcknowledgedWarning, type Warning } from "@/shared/errors";
import { formatPaise } from "@/shared/money";
import type { UnitOfWork } from "@/shared/uow";
import { reasonsText, requireAcknowledged } from "@/shared/warnings";
import { bedDays, DOSE_WINDOW_MINUTES, minutesOff, scheduleFor } from "../domain/types";
import type { AdmissionRow, IpdRepository } from "../repositories/ipd.repository";

type Repos = Pick<CoreRepositories, "audit" | "counters" | "idempotency"> & { ipd: IpdRepository };

/**
 * IPD: one active admission per patient, one patient per bed (database
 * exclusion constraint), bed charges follow the bed history through
 * transfers by midnight census; daily charge job and final bill use the same
 * calculation, so they always agree. Daily charges are idempotent.
 */
export class IpdService {
  constructor(
    private readonly repos: Repos,
    private readonly uow: UnitOfWork<Repos & { billing: Pick<BillingRepository, "pendingCharges"> } & Record<string, unknown>>,
    private readonly billing: BillingService,
    private readonly opd: OpdService,
    private readonly patients: PatientService,
    private readonly lab: LabService,
  ) {}

  wards(branchId?: string) {
    return this.repos.ipd.wards(branchId);
  }
  active(branchId?: string) {
    return this.repos.ipd.activeAdmissions(branchId);
  }
  async get(id: string): Promise<AdmissionRow> {
    const a = await this.repos.ipd.findAdmission(id);
    if (!a) throw new NotFoundError("admission");
    return a;
  }

  async createWard(actor: Actor, input: { name: string; type: string; dailyCharge: number }) {
    return this.uow.run(async (r) => {
      const w = await r.ipd.createWard({ branchId: actor.branchId, name: input.name, type: input.type, dailyChargePaise: input.dailyCharge }, actor.id);
      await r.audit.append(actor, { action: "ward.create", entity: "Ward", entityId: w.id, after: input });
      return w;
    });
  }
  async addBed(actor: Actor, input: { wardId: string; code: string }) {
    return this.uow.run(async (r) => {
      const b = await r.ipd.addBed(input, actor.id);
      await r.audit.append(actor, { action: "bed.create", entity: "Bed", entityId: b.id, after: input });
      return b;
    });
  }
  /** Block or release a bed, mark it cleaned. An occupied bed can only be freed by transfer or discharge. */
  async setBedStatus(actor: Actor, input: { bedId: string; status: "AVAILABLE" | "BLOCKED" | "CLEANING" }) {
    return this.uow.run(async (r) => {
      if (!(await r.ipd.setBedStatus(input.bedId, ["AVAILABLE", "BLOCKED", "CLEANING"], input.status))) throw new BlockedError("BED_OCCUPIED", "v.ipd.bedOccupied", "bedId");
      await r.audit.append(actor, { action: "bed.status", entity: "Bed", entityId: input.bedId, after: { status: input.status } });
    });
  }

  /** Block: bed occupied, blocked or not cleaned; patient already admitted. */
  async admit(actor: Actor, input: { patientId: string; bedId: string; doctorId?: string; reason?: string; advance?: number; advanceMode?: "CASH" | "UPI" | "CARD" | "BANK"; advanceReference?: string; idempotencyKey: string }) {
    const bed = await this.repos.ipd.findBed(input.bedId);
    if (!bed) throw new NotFoundError("bed");
    sameBranchOrNotFound(actor, bed.branchId, "bed");
    if (bed.status !== "AVAILABLE") throw new BlockedError("BED_NOT_AVAILABLE", "v.ipd.bedNotAvailable", "bedId", { status: bed.status });
    const result = await this.uow.run(async (r) => {
      const claim = await r.idempotency.claim("ipd.admit", input.idempotencyKey, actor.id);
      if (!claim.firstTime) return claim.result as { id: string; number: string };
      const now = new Date();
      if (!(await r.ipd.setBedStatus(bed.id, ["AVAILABLE"], "OCCUPIED"))) throw new BlockedError("BED_NOT_AVAILABLE", "v.ipd.bedNotAvailable", "bedId");
      const enc = await this.opd.openEncounterInTx(r, actor, { patientId: input.patientId, doctorId: input.doctorId ?? null, type: "IPD" });
      const year = istDate().slice(0, 4);
      const number = `IP-${year}-${String(await r.counters.next("admission", year)).padStart(5, "0")}`;
      const adm = await r.ipd.createAdmission({ branchId: actor.branchId, number, patientId: input.patientId, encounterId: enc.id, admittingDoctorId: input.doctorId ?? null, reason: input.reason ?? null, admittedAt: now }, actor.id);
      await r.ipd.openStay({ admissionId: adm.id, bedId: bed.id, startAt: now, dailyChargePaise: bed.dailyChargePaise }, actor.id);
      const res = { id: adm.id, number };
      await r.idempotency.complete("ipd.admit", input.idempotencyKey, res);
      await r.audit.append(actor, { action: "ipd.admit", entity: "Admission", entityId: adm.id, after: { number, bed: bed.code } });
      return res;
    });
    if (input.advance && input.advance > 0) {
      await this.billing.collect(actor, { patientId: input.patientId, invoiceId: undefined, amount: input.advance, mode: input.advanceMode ?? "CASH", reference: input.advanceReference, asAdvance: false, counter: "MAIN", idempotencyKey: `${input.idempotencyKey}:adv` });
    }
    return result;
  }

  /** Block: transfer to the same bed or to a bed that is not available. */
  async transfer(actor: Actor, input: { admissionId: string; toBedId: string }, at = new Date()) {
    const adm = await this.get(input.admissionId);
    sameBranchOrNotFound(actor, adm.branchId, "admission");
    if (adm.status !== "ADMITTED") throw new BlockedError("NOT_ADMITTED", "v.ipd.notAdmitted");
    const current = adm.stays.find((s) => s.endAt === null);
    if (current?.bedId === input.toBedId) throw new BlockedError("SAME_BED", "v.ipd.sameBed", "toBedId");
    const bed = await this.repos.ipd.findBed(input.toBedId);
    if (!bed) throw new NotFoundError("bed");
    if (bed.status !== "AVAILABLE") throw new BlockedError("BED_NOT_AVAILABLE", "v.ipd.bedNotAvailable", "toBedId", { status: bed.status });
    return this.uow.run(async (r) => {
      if (!(await r.ipd.setBedStatus(bed.id, ["AVAILABLE"], "OCCUPIED"))) throw new BlockedError("BED_NOT_AVAILABLE", "v.ipd.bedNotAvailable", "toBedId");
      const closed = await r.ipd.closeStay(adm.id, at);
      if (closed) await r.ipd.setBedStatus(closed.bedId, ["OCCUPIED"], "CLEANING");
      await r.ipd.openStay({ admissionId: adm.id, bedId: bed.id, startAt: at, dailyChargePaise: bed.dailyChargePaise }, actor.id);
      await r.audit.append(actor, { action: "ipd.transfer", entity: "Admission", entityId: adm.id, after: { toBed: bed.code } });
    });
  }

  /** Bed charges up to `until`; posted idempotently (one charge per stay per day). */
  private async postBedCharges(r: Repos, actor: Actor, adm: AdmissionRow, until: Date, final: boolean) {
    for (const day of bedDays(adm.stays, adm.admittedAt, until, final)) {
      const bed = await r.ipd.findBed(day.bedId);
      await this.billing.addChargeInTx(r, actor, {
        encounterId: adm.encounterId, patientId: adm.patientId, category: "BED", description: `Bed ${bed?.code ?? ""} — ${day.date}`, quantity: 1,
        unitPricePaise: day.amountPaise, sourceType: "ipd.bed-day", sourceId: `${day.stayId}:${day.date}`,
      });
    }
  }

  /** Daily job: charges every completed day for every admitted patient. Safe to run many times. */
  async dailyCharges(actor: Actor, now = new Date()) {
    let n = 0;
    for (const adm of await this.repos.ipd.activeAdmissions()) {
      await this.uow.run((r) => this.postBedCharges(r, actor, adm, now, false));
      n++;
    }
    return n;
  }

  /**
   * Block: discharge before admission. Warn: unpaid dues, reports not yet
   * approved. Posts the final bed charges, then the final bill.
   */
  async discharge(actor: Actor, input: { admissionId: string; acknowledgedWarnings: AcknowledgedWarning[] }, at = new Date()) {
    const adm = await this.get(input.admissionId);
    sameBranchOrNotFound(actor, adm.branchId, "admission");
    if (adm.status !== "ADMITTED") throw new BlockedError("NOT_ADMITTED", "v.ipd.notAdmitted");
    if (at <= adm.admittedAt) throw new ValidationError({ dischargedAt: ["v.ipd.dischargeBeforeAdmission"] });
    const ids = await this.patients.historyIds(adm.patientId);
    const projectedBeds = bedDays(adm.stays.map((s) => (s.endAt ? s : { ...s, endAt: at })), adm.admittedAt, at, true);
    const pending = await this.billing.pendingCharges({ encounterId: adm.encounterId });
    const alreadyPosted = new Set(pending.filter((c) => c.sourceType === "ipd.bed-day").map((c) => c.sourceId));
    const outstanding = pending.reduce((a, c) => a + c.quantity * c.unitPricePaise, 0) + projectedBeds.filter((d) => !alreadyPosted.has(`${d.stayId}:${d.date}`)).reduce((a, d) => a + d.amountPaise, 0) + (await this.billing.patientDues(ids));
    const advance = await this.billing.advanceBalance(ids);
    const pendingReports = (await this.lab.list({ patientIds: ids, limit: 100 })).filter((o) => o.status !== "APPROVED" && o.status !== "CANCELLED");
    const warnings: Warning[] = [];
    if (outstanding > advance) warnings.push({ code: "DISCHARGE_WITH_DUES", message: "w.ipd.dues", params: { amount: formatPaise(outstanding - advance) } });
    if (pendingReports.length) warnings.push({ code: "PENDING_REPORTS", message: "w.ipd.pendingReports", params: { count: pendingReports.length } });
    const acks = requireAcknowledged(warnings, input.acknowledgedWarnings);
    return this.uow.run(async (r) => {
      const closed = await r.ipd.closeStay(adm.id, at);
      if (closed) await r.ipd.setBedStatus(closed.bedId, ["OCCUPIED"], "CLEANING");
      const fresh = (await r.ipd.findAdmission(adm.id))!;
      await this.postBedCharges(r, actor, fresh, at, true);
      await r.ipd.discharge(adm.id, adm.version, at);
      await r.ipd.stopAllMedOrders(adm.id, at);
      const charges = await r.billing.pendingCharges({ encounterId: adm.encounterId });
      let invoiceId: string | null = null;
      if (charges.length) invoiceId = (await this.billing.invoiceEncounterInTx(r, actor, { patientId: adm.patientId, encounterId: adm.encounterId })).id;
      await r.audit.append(actor, { action: "ipd.discharge", entity: "Admission", entityId: adm.id, after: { invoiceId }, reason: reasonsText(acks) });
      return { invoiceId };
    });
  }

  // ---------- nursing ----------
  medOrders(admissionId: string) {
    return this.repos.ipd.medOrders(admissionId);
  }

  async orderMedication(actor: Actor, input: { admissionId: string; medicineName: string; dose: string; route: string; times: string[]; instructions?: string }) {
    if (!actor.roleKeys?.includes("doctor")) throw new ForbiddenError("v.rx.doctorOnly", "NOT_A_DOCTOR");
    const adm = await this.get(input.admissionId);
    if (adm.status !== "ADMITTED") throw new BlockedError("NOT_ADMITTED", "v.ipd.notAdmitted");
    return this.uow.run(async (r) => {
      const o = await r.ipd.addMedOrder({ admissionId: adm.id, medicineName: input.medicineName, dose: input.dose, route: input.route, times: [...new Set(input.times)].sort(), instructions: input.instructions ?? null, startAt: new Date() }, actor.id);
      await r.audit.append(actor, { action: "ipd.med.order", entity: "Admission", entityId: adm.id, after: { orderId: o.id, medicine: input.medicineName } });
      return o;
    });
  }

  async stopMedication(actor: Actor, orderId: string) {
    await this.uow.run(async (r) => {
      await r.ipd.stopMedOrder(orderId, new Date());
      await r.audit.append(actor, { action: "ipd.med.stop", entity: "MedicationOrder", entityId: orderId });
    });
  }

  /**
   * Medicine administration record. Block: no active order, same dose twice,
   * time in the future. Warn: given more than 60 minutes early or late.
   */
  async recordDose(actor: Actor, input: { orderId: string; scheduledAt: Date; givenAt?: Date; status: "GIVEN" | "MISSED" | "REFUSED" | "HELD"; reason?: string; acknowledgedWarnings: AcknowledgedWarning[] }, now = new Date()) {
    const order = await this.repos.ipd.findMedOrder(input.orderId);
    if (!order || order.status !== "ACTIVE") throw new BlockedError("NO_ACTIVE_ORDER", "v.ipd.noActiveOrder", "orderId");
    const adm = await this.get(order.admissionId);
    if (adm.status !== "ADMITTED") throw new BlockedError("NOT_ADMITTED", "v.ipd.notAdmitted");
    const givenAt = input.givenAt ?? now;
    if (givenAt.getTime() > now.getTime() + 60_000) throw new ValidationError({ givenAt: ["v.time.future"] });
    const valid = scheduleFor(istDate(input.scheduledAt), order.times).some((s) => s.getTime() === input.scheduledAt.getTime());
    if (!valid) throw new ValidationError({ scheduledAt: ["v.ipd.notScheduled"] });
    if (input.status !== "GIVEN" && !input.reason) throw new ValidationError({ reason: ["v.reason.required"] });
    const off = minutesOff(input.scheduledAt, givenAt);
    const warnings: Warning[] = input.status === "GIVEN" && Math.abs(off) > DOSE_WINDOW_MINUTES ? [{ code: "EARLY_LATE_DOSE", message: off < 0 ? "w.ipd.early" : "w.ipd.late", params: { minutes: Math.abs(off) } }] : [];
    const acks = requireAcknowledged(warnings, input.acknowledgedWarnings);
    return this.uow.run(async (r) => {
      await r.ipd.recordDose({ orderId: order.id, admissionId: adm.id, scheduledAt: input.scheduledAt, givenAt, status: input.status, reason: [input.reason, reasonsText(acks)].filter(Boolean).join("; ") || null }, actor.id);
      await r.audit.append(actor, { action: "ipd.mar", entity: "Admission", entityId: adm.id, after: { orderId: order.id, status: input.status }, reason: reasonsText(acks) });
    });
  }

  /** Today's due doses with what was recorded. */
  async marForDay(admissionId: string, date = istDate()) {
    const orders = (await this.repos.ipd.medOrders(admissionId)).filter((o) => o.status === "ACTIVE");
    const from = scheduleFor(date, ["00:00"])[0]!;
    const to = new Date(from.getTime() + 86_400_000);
    const recorded = await this.repos.ipd.doses(admissionId, from, to);
    return orders.flatMap((o) => scheduleFor(date, o.times).map((at) => ({ order: o, scheduledAt: at, recorded: recorded.find((d) => d.orderId === o.id && d.scheduledAt.getTime() === at.getTime()) ?? null })));
  }

  async addNote(actor: Actor, input: { admissionId: string; kind: "NOTE" | "HANDOVER"; note: string }) {
    await this.uow.run(async (r) => {
      await r.ipd.addNote(input, actor.id);
      await r.audit.append(actor, { action: `ipd.${input.kind.toLowerCase()}`, entity: "Admission", entityId: input.admissionId });
    });
  }
  notes(admissionId: string) {
    return this.repos.ipd.notes(admissionId);
  }

  summary(admissionId: string) {
    return this.repos.ipd.summary(admissionId);
  }
  async saveSummary(actor: Actor, input: { admissionId: string; diagnosis?: string; courseInHospital?: string; procedures?: string; conditionAtDischarge?: string; medicationsAdvice?: string; followUp?: string }) {
    const existing = await this.repos.ipd.summary(input.admissionId);
    if (existing?.status === "SIGNED") throw new BlockedError("SUMMARY_SIGNED", "errors.immutable");
    return this.uow.run(async (r) => {
      const s = await r.ipd.saveSummary(input.admissionId, { diagnosis: input.diagnosis ?? null, courseInHospital: input.courseInHospital ?? null, procedures: input.procedures ?? null, conditionAtDischarge: input.conditionAtDischarge ?? null, medicationsAdvice: input.medicationsAdvice ?? null, followUp: input.followUp ?? null }, actor.id);
      await r.audit.append(actor, { action: "ipd.summary.save", entity: "Admission", entityId: input.admissionId });
      return s;
    });
  }
  /** Signed discharge summaries are never edited (database trigger). */
  async signSummary(actor: Actor, admissionId: string, version: number) {
    if (!actor.roleKeys?.includes("doctor")) throw new ForbiddenError("v.rx.doctorOnly", "NOT_A_DOCTOR");
    await this.uow.run(async (r) => {
      await r.ipd.signSummary(admissionId, version, actor.id);
      await r.audit.append(actor, { action: "ipd.summary.sign", entity: "Admission", entityId: admissionId });
    });
  }
}
