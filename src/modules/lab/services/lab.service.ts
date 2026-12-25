import type { Actor } from "@/modules/core/domain/types";
import type { CoreRepositories } from "@/modules/core/repositories/core.repository";
import type { BillingService } from "@/modules/billing/services/billing.service";
import type { OpdService } from "@/modules/opd/services/opd.service";
import type { PatientService } from "@/modules/patients/services/patient.service";
import { ageOn, istDate } from "@/shared/dates";
import { BlockedError, ForbiddenError, NotFoundError, ValidationError, type AcknowledgedWarning, type Warning } from "@/shared/errors";
import type { UnitOfWork } from "@/shared/uow";
import { reasonsText, requireAcknowledged } from "@/shared/warnings";
import { bigChange, flagFor, isCritical, pickRange, type LabOrderView, type Range } from "../domain/types";
import type { LabRepository } from "../repositories/lab.repository";

type Repos = Pick<CoreRepositories, "audit" | "counters" | "idempotency"> & { lab: LabRepository };

/** Port: hands an approved report to the patient (short-lived link + WhatsApp). */
export interface ReportDeliveryPort {
  deliver(tx: unknown, input: { kind: "LAB" | "RADIOLOGY"; orderId: string; patientId: string; number: string }): Promise<void>;
}

/**
 * Laboratory: results need a collected sample and the right type of value;
 * only staff with `lab.approve` approve; critical values must be acknowledged
 * first; an unapproved report can never reach the patient (also enforced by a
 * database trigger on every delivery).
 */
export class LabService {
  private delivery: ReportDeliveryPort | null = null;
  constructor(
    private readonly repos: Repos,
    private readonly uow: UnitOfWork<Repos & Record<string, unknown>>,
    private readonly billing: BillingService,
    private readonly opd: OpdService,
    private readonly patients: PatientService,
  ) {}

  connectDelivery(p: ReportDeliveryPort) {
    this.delivery = p;
  }

  tests(activeOnly = false) {
    return this.repos.lab.tests(activeOnly);
  }
  ranges(testId: string) {
    return this.repos.lab.ranges(testId);
  }

  async saveTest(actor: Actor, input: { testId?: string; version?: number; code: string; name: string; sampleType: string; valueType: "NUMBER" | "TEXT" | "OPTION"; unit?: string; options: string[]; price: number; active: boolean }) {
    return this.uow.run(async (r) => {
      const t = await r.lab.saveTest({ id: input.testId, version: input.version, code: input.code, name: input.name, sampleType: input.sampleType, valueType: input.valueType, unit: input.unit ?? null, options: input.options, pricePaise: input.price, active: input.active }, actor.id);
      await r.audit.append(actor, { action: "lab.test.save", entity: "LabTest", entityId: t.id, after: t });
      return t;
    });
  }

  /** Reference ranges are entered and approved by the laboratory. */
  async addRange(actor: Actor, input: Omit<Range, "id" | "approvedBy" | "active" | "gender"> & { gender?: string }) {
    return this.uow.run(async (r) => {
      const range = await r.lab.addRange({ ...input, gender: input.gender ?? null }, actor.id);
      await r.audit.append(actor, { action: "lab.range.add", entity: "LabTest", entityId: input.testId, after: range });
      return range;
    });
  }

  async approveRange(actor: Actor, rangeId: string, testId: string) {
    if (!actor.permissions.has("lab.approve")) throw new ForbiddenError("v.lab.notAuthorised", "NOT_AUTHORISED");
    await this.uow.run(async (r) => {
      await r.lab.approveRange(rangeId, actor.id);
      await r.audit.append(actor, { action: "lab.range.approve", entity: "LabTest", entityId: testId, after: { rangeId } });
    });
  }

  /** Orders tests and adds their charges to the visit. */
  async order(actor: Actor, input: { patientId: string; encounterId?: string; prescriptionId?: string; testIds: string[]; idempotencyKey: string }) {
    const tests = await Promise.all(input.testIds.map((id) => this.repos.lab.findTest(id)));
    if (tests.some((t) => !t || !t.active)) throw new ValidationError({ testIds: ["v.lab.unknownTest"] });
    return this.uow.run(async (r) => {
      const claim = await r.idempotency.claim("lab.order", input.idempotencyKey, actor.id);
      if (!claim.firstTime) return claim.result as { id: string; number: string };
      const encounterId = input.encounterId ?? (await this.opd.openEncounterInTx(r, actor, { patientId: input.patientId })).id;
      const year = istDate().slice(0, 4);
      const number = `LAB-${year}-${String(await r.counters.next("lab-order", year)).padStart(6, "0")}`;
      const order = await r.lab.createOrder({ branchId: actor.branchId, number, patientId: input.patientId, encounterId, prescriptionId: input.prescriptionId ?? null, testIds: input.testIds }, actor.id);
      for (const ot of order.orderTests) {
        const t = tests.find((x) => x!.id === ot.testId)!;
        if (t.pricePaise > 0) await this.billing.addChargeInTx(r, actor, { encounterId, patientId: input.patientId, category: "LAB", description: t.name, quantity: 1, unitPricePaise: t.pricePaise, sourceType: "lab.order.test", sourceId: ot.id });
      }
      const result = { id: order.id, number };
      await r.idempotency.complete("lab.order", input.idempotencyKey, result);
      await r.audit.append(actor, { action: "lab.order", entity: "LabOrder", entityId: order.id, after: { number, tests: input.testIds.length } });
      return result;
    });
  }

  async get(orderId: string): Promise<LabOrderView> {
    const o = await this.repos.lab.findOrder(orderId);
    if (!o) throw new NotFoundError("labOrder");
    const p = await this.patients.get(o.patientId);
    const age = p.dob ? ageOn(p.dob) : null;
    return { ...o, tests: o.tests.map((t) => ({ ...t, range: pickRange(t.ranges, p.gender, age) })) };
  }

  list(params: { status?: string; patientIds?: string[]; limit?: number } = {}) {
    return this.repos.lab.listOrders({ ...params, limit: params.limit ?? 50 });
  }

  /** Sample collection with a barcode from an atomic counter. */
  async collect(actor: Actor, input: { orderId: string; orderTestIds: string[]; sampleType: string }) {
    return this.uow.run(async (r) => {
      const o = await r.lab.findOrder(input.orderId);
      if (!o) throw new NotFoundError("labOrder");
      if (o.status === "APPROVED" || o.status === "CANCELLED") throw new BlockedError("ORDER_CLOSED", "errors.immutable");
      if (input.orderTestIds.some((id) => !o.tests.some((t) => t.id === id))) throw new ValidationError({ orderTestIds: ["v.invalidId"] });
      const year = istDate().slice(2, 4);
      const barcode = `S${year}${String(await r.counters.next("lab-sample", istDate().slice(0, 4))).padStart(7, "0")}`;
      const sample = await r.lab.createSample({ orderId: o.id, barcode, sampleType: input.sampleType, collectedBy: actor.id });
      await r.lab.attachSample(input.orderTestIds, sample.id);
      if (o.status === "ORDERED") await r.lab.setStatus(o.id, null, "SAMPLE_COLLECTED");
      await r.audit.append(actor, { action: "lab.sample.collect", entity: "LabOrder", entityId: o.id, after: { barcode } });
      return { barcode };
    });
  }

  /**
   * Block: no collected sample, wrong type of value.
   * Warn: outside the reference range, critical value, large change from last result.
   */
  async enterResult(actor: Actor, input: { orderTestId: string; value: string; acknowledgedWarnings: AcknowledgedWarning[] }) {
    const order = await this.orderOfTest(input.orderTestId);
    const t = order.tests.find((x) => x.id === input.orderTestId)!;
    if (order.status === "APPROVED") throw new BlockedError("ORDER_APPROVED", "errors.immutable");
    if (!t.sampleId) throw new BlockedError("NO_SAMPLE", "v.lab.noSample", "value");
    let valueNumber: number | null = null;
    let valueText: string | null = null;
    let flag: "NORMAL" | "LOW" | "HIGH" | "CRITICAL_LOW" | "CRITICAL_HIGH" | "ABNORMAL" = "NORMAL";
    const warnings: Warning[] = [];
    if (t.valueType === "NUMBER") {
      const v = Number(input.value.replace(/,/g, ""));
      if (!Number.isFinite(v) || !/^-?\d+(\.\d+)?$/.test(input.value.replace(/,/g, "").trim())) throw new ValidationError({ value: ["v.lab.wrongType"] });
      valueNumber = v;
      flag = flagFor(v, t.range);
      if (flag !== "NORMAL") warnings.push({ code: isCritical(flag) ? "CRITICAL_VALUE" : "OUT_OF_RANGE", message: isCritical(flag) ? "w.lab.critical" : "w.lab.outOfRange", params: { test: t.testName, value: v } });
      const ids = await this.patients.historyIds(order.patientId);
      const prev = await this.repos.lab.previousNumeric(ids, t.testId, order.id);
      if (bigChange(prev, v)) warnings.push({ code: "BIG_CHANGE", message: "w.lab.bigChange", params: { test: t.testName, previous: prev ?? 0, value: v } });
    } else if (t.valueType === "OPTION") {
      if (!t.options.includes(input.value)) throw new ValidationError({ value: ["v.lab.wrongType"] });
      valueText = input.value;
    } else {
      valueText = input.value;
    }
    const acks = requireAcknowledged(warnings, input.acknowledgedWarnings);
    return this.uow.run(async (r) => {
      await r.lab.upsertResult(input.orderTestId, { valueNumber, valueText, flag, warningReason: reasonsText(acks), enteredBy: actor.id });
      const fresh = (await r.lab.findOrder(order.id))!;
      if (fresh.tests.every((x) => x.result) && fresh.status !== "RESULTED") await r.lab.setStatus(order.id, null, "RESULTED");
      await r.audit.append(actor, { action: "lab.result", entity: "LabOrder", entityId: order.id, after: { orderTestId: input.orderTestId, flag }, reason: reasonsText(acks) });
      return { flag };
    });
  }

  /** Critical values are highlighted and need an acknowledgement before approval. */
  async acknowledgeCritical(actor: Actor, orderTestId: string) {
    const order = await this.orderOfTest(orderTestId);
    const t = order.tests.find((x) => x.id === orderTestId)!;
    if (!t.result || !isCritical(t.result.flag)) throw new BlockedError("NOT_CRITICAL", "v.lab.notCritical");
    await this.uow.run(async (r) => {
      await r.lab.ackCritical(orderTestId, actor.id);
      await r.audit.append(actor, { action: "lab.critical.ack", entity: "LabOrder", entityId: order.id, after: { orderTestId } });
    });
  }

  /** Block: approval by an unauthorised person, missing results, unacknowledged critical values. */
  async approve(actor: Actor, input: { orderId: string; version: number }) {
    if (!actor.permissions.has("lab.approve")) throw new ForbiddenError("v.lab.notAuthorised", "NOT_AUTHORISED");
    const o = await this.get(input.orderId);
    if (o.status === "APPROVED") throw new BlockedError("ALREADY_APPROVED", "errors.immutable");
    if (o.tests.some((t) => !t.result)) throw new BlockedError("RESULTS_MISSING", "v.lab.resultsMissing");
    if (o.tests.some((t) => t.result && isCritical(t.result.flag) && !t.result.criticalAckAt)) throw new BlockedError("CRITICAL_NOT_ACKED", "v.lab.criticalNotAcked");
    return this.uow.run(async (r) => {
      await r.lab.setStatus(o.id, input.version, "APPROVED", { by: actor.id, at: new Date() });
      await r.audit.append(actor, { action: "lab.approve", entity: "LabOrder", entityId: o.id, after: { number: o.number } });
      return { ok: true };
    });
  }

  /** Sends or prints the report. Block: sending before approval (the database also refuses). */
  async deliver(actor: Actor, input: { orderId: string; channel: "WHATSAPP" | "PRINT" | "LINK" }) {
    const o = await this.repos.lab.findOrder(input.orderId);
    if (!o) throw new NotFoundError("labOrder");
    if (o.status !== "APPROVED") throw new BlockedError("NOT_APPROVED", "v.lab.notApproved");
    return this.uow.run(async (r) => {
      await r.lab.recordDelivery("LAB", o.id, input.channel, actor.id);
      if (input.channel === "WHATSAPP") await this.delivery?.deliver(r, { kind: "LAB", orderId: o.id, patientId: o.patientId, number: o.number });
      await r.audit.append(actor, { action: "lab.deliver", entity: "LabOrder", entityId: o.id, after: { channel: input.channel } });
    });
  }

  private async orderOfTest(orderTestId: string): Promise<LabOrderView> {
    const id = await this.repos.lab.orderIdForTest(orderTestId);
    if (!id) throw new NotFoundError("labOrderTest");
    return this.get(id);
  }
}
