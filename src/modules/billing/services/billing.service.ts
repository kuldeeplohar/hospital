import { sameBranchOrNotFound, type Actor } from "@/modules/core/domain/types";
import type { CoreRepositories } from "@/modules/core/repositories/core.repository";
import type { SettingsService } from "@/modules/core/services/settings.service";
import type { Encounter } from "@/modules/opd/domain/types";
import type { Doctor } from "@/modules/schedule/domain/types";
import { istDate, type IsoDate } from "@/shared/dates";
import { BlockedError, NotFoundError, type AcknowledgedWarning, type Warning } from "@/shared/errors";
import { formatPaise } from "@/shared/money";
import type { UnitOfWork } from "@/shared/uow";
import { reasonsText, requireAcknowledged } from "@/shared/warnings";
import { buildLines, dueOf, financialYear, isInterState, type ChargeCategory, type Invoice, type Payment, type PaymentMode } from "../domain/types";
import type { BillingRepository } from "../repositories/billing.repository";
import type { PaymentInput, RefundInput } from "../schemas/billing.schemas";

type Repos = Pick<CoreRepositories, "audit" | "counters" | "idempotency"> & { billing: BillingRepository };

/** Port: WhatsApp outbox, called inside the same transaction. */
export interface BillingNotifier {
  invoiceFinalized(tx: unknown, invoice: Invoice): Promise<void>;
}

/** Other modules add charges through this (pharmacy, lab, OT, beds). */
export interface ChargeRequest {
  encounterId: string;
  patientId: string;
  category: ChargeCategory;
  description: string;
  quantity: number;
  unitPricePaise: number;
  taxRateBp?: number;
  hsnSac?: string | null;
  serviceItemId?: string | null;
  sourceType: string;
  sourceId: string;
}

/** Port to the insurance module, so billing never imports it. */
export interface InsurancePort {
  outstandingByInvoice(tx: unknown, invoiceIds: string[]): Promise<Map<string, number>>;
}

export class BillingService {
  private notifier: BillingNotifier | null = null;
  private insurance: InsurancePort | null = null;
  constructor(
    private readonly repos: Repos,
    private readonly uow: UnitOfWork<Repos>,
    private readonly settings: SettingsService,
  ) {}

  connectNotifier(n: BillingNotifier) {
    this.notifier = n;
  }

  /** Insurance module (if present) tells billing how much of each invoice the insurer is still expected to pay. */
  connectInsurance(port: InsurancePort) {
    this.insurance = port;
  }

  private async insurerOutstanding(tx: unknown, invoiceIds: string[]): Promise<Map<string, number>> {
    return this.insurance && invoiceIds.length ? this.insurance.outstandingByInvoice(tx, invoiceIds) : new Map();
  }

  /** Patient dues only: the part of each invoice the insurer is still expected to pay is not the patient's. */
  private async patientDuesVia(repo: BillingRepository, tx: unknown, patientIds: string[], excludeInvoiceId?: string): Promise<number> {
    if (!this.insurance) return repo.patientDues(patientIds, excludeInvoiceId);
    const rows = await repo.invoiceDues(patientIds, excludeInvoiceId);
    const insurer = await this.insurerOutstanding(tx, rows.map((r) => r.id));
    return rows.reduce((a, r) => a + Math.max(0, r.due - Math.min(r.due, insurer.get(r.id) ?? 0)), 0);
  }

  /**
   * Insurer settlement on a final invoice (mode INSURANCE, counter INSURER).
   * Called by the insurance module inside its transaction; amount must not exceed the due.
   */
  async insurerPaymentInTx(tx: unknown, actor: Actor, input: { invoiceId: string; patientId: string; amount: number; reference: string; idempotencyKey: string }): Promise<Payment> {
    const r = tx as Repos;
    const claim = await r.idempotency.claim("payment", input.idempotencyKey, actor.id);
    if (!claim.firstTime) {
      const existing = await r.billing.paymentByKey(input.idempotencyKey);
      if (existing) return existing;
      throw new BlockedError("DUPLICATE_SUBMIT", "errors.conflict");
    }
    const inv = await r.billing.lockInvoice(input.invoiceId);
    if (!inv || inv.patientId !== input.patientId) throw new NotFoundError("invoice");
    if (inv.status !== "FINAL") throw new BlockedError("INVOICE_NOT_FINAL", "v.billing.notFinal");
    if (input.amount > dueOf(inv)) throw new BlockedError("PAYMENT_ABOVE_DUE", "v.billing.aboveDue", "amount", { due: formatPaise(dueOf(inv)) });
    const businessDate = istDate();
    const settings = await this.settings.get("billing", r);
    const fy = financialYear(businessDate);
    const receiptNumber = `${settings.receiptPrefix}-${fy}-${String(await r.counters.next("receipt", fy)).padStart(6, "0")}`;
    const payment = await r.billing.createPayment({ branchId: actor.branchId, receiptNumber, patientId: input.patientId, invoiceId: inv.id, kind: "PAYMENT", mode: "INSURANCE", amountPaise: input.amount, reference: input.reference, counter: "INSURER", businessDate, idempotencyKey: input.idempotencyKey }, actor.id);
    if (!(await r.billing.applyPayment(inv.id, input.amount))) throw new BlockedError("PAYMENT_ABOVE_DUE", "v.billing.aboveDue", "amount");
    await r.audit.append(actor, { action: "payment.insurer", entity: "Invoice", entityId: inv.id, after: { amount: input.amount, receipt: receiptNumber } });
    return payment;
  }

  // ---------- catalogue & tax settings ----------
  taxRates() {
    return this.repos.billing.taxRates();
  }
  serviceItems(activeOnly = false) {
    return this.repos.billing.serviceItems(activeOnly);
  }

  async createTaxRate(actor: Actor, input: { name: string; ratePercent: number }) {
    const rateBp = Math.round(input.ratePercent * 100);
    return this.uow.run(async (r) => {
      const t = await r.billing.createTaxRate(input.name, rateBp, actor.id);
      await r.audit.append(actor, { action: "tax.create", entity: "TaxRate", entityId: t.id, after: t });
      return t;
    });
  }

  async saveServiceItem(actor: Actor, input: { serviceItemId?: string; version?: number; code: string; name: string; category: ChargeCategory; price: number; hsnSac?: string; taxRateId?: string; taxExempt: boolean; active: boolean }) {
    return this.uow.run(async (r) => {
      const before = input.serviceItemId ? await r.billing.findServiceItem(input.serviceItemId) : null;
      const s = await r.billing.saveServiceItem(
        { id: input.serviceItemId, version: input.version, code: input.code, name: input.name, category: input.category, pricePaise: input.price, hsnSac: input.hsnSac ?? null, taxRateId: input.taxExempt ? null : (input.taxRateId ?? null), taxExempt: input.taxExempt, active: input.active },
        actor.id,
      );
      await r.audit.append(actor, { action: before ? "service.update" : "service.create", entity: "ServiceItem", entityId: s.id, before, after: s });
      return s;
    });
  }

  private async taxBpFor(r: Repos, serviceItemId: string | null | undefined): Promise<number> {
    if (!serviceItemId) return 0;
    const item = await r.billing.findServiceItem(serviceItemId);
    if (!item || item.taxExempt || !item.taxRateId) return 0;
    const rate = (await r.billing.taxRates()).find((t) => t.id === item.taxRateId && t.active);
    return rate?.rateBp ?? 0;
  }

  // ---------- charges ----------
  /** Adds a charge inside the caller's transaction (idempotent on source). */
  async addChargeInTx(tx: unknown, actor: Actor, req: ChargeRequest) {
    const r = tx as Repos;
    const taxRateBp = req.taxRateBp ?? (await this.taxBpFor(r, req.serviceItemId));
    return r.billing.addCharge(
      {
        branchId: actor.branchId, encounterId: req.encounterId, patientId: req.patientId, serviceItemId: req.serviceItemId ?? null, category: req.category,
        description: req.description, hsnSac: req.hsnSac ?? null, quantity: req.quantity, unitPricePaise: req.unitPricePaise, taxRateBp, sourceType: req.sourceType, sourceId: req.sourceId,
      },
      actor.id,
    );
  }

  addCharge(actor: Actor, req: ChargeRequest) {
    return this.uow.run((r) => this.addChargeInTx(r, actor, req));
  }

  /** Consultation charge for a new OPD encounter (doctor fee, catalogue tax settings). */
  async consultationCharge(tx: unknown, encounter: Encounter, doctor: Doctor, actor: Actor) {
    const opts = await this.settings.get("opd.options", tx);
    if (!opts.autoCreateConsultationCharge || doctor.consultationFeePaise <= 0) return;
    const r = tx as Repos;
    const item = await r.billing.findServiceItemByCode("CONSULTATION");
    await this.addChargeInTx(tx, actor, {
      encounterId: encounter.id, patientId: encounter.patientId, category: "CONSULTATION", description: `Consultation — ${doctor.name}`, quantity: 1,
      unitPricePaise: doctor.consultationFeePaise, serviceItemId: item?.id ?? null, hsnSac: item?.hsnSac ?? null, sourceType: "encounter.consultation", sourceId: encounter.id,
    });
  }

  pendingCharges(params: { encounterId?: string; patientId?: string }) {
    return this.repos.billing.pendingCharges(params);
  }

  // ---------- invoices ----------
  private async interState(invoice: Pick<Invoice, "buyerGstin" | "placeOfSupply">, via?: unknown) {
    const profile = await this.settings.get("clinic.profile", via);
    return isInterState(profile.stateCode ?? profile.gstin?.slice(0, 2), invoice.buyerGstin, invoice.placeOfSupply);
  }

  private async recalc(r: Repos, invoice: Invoice, discountPaise: number, discountReason: string | null, buyerGstin: string | null) {
    const charges = await r.billing.chargesForInvoice(invoice.id);
    const { lines, totals } = buildLines(charges, discountPaise, await this.interState({ buyerGstin, placeOfSupply: invoice.placeOfSupply }, r));
    return r.billing.saveDraft(invoice.id, invoice.version, { lines, totals, discountReason, buyerGstin });
  }

  /** Draft invoice for a patient, collecting every pending charge of the encounter (or patient). */
  async createDraft(actor: Actor, input: { patientId: string; encounterId?: string; idempotencyKey: string }): Promise<Invoice> {
    return this.uow.run(async (r) => {
      const claim = await r.idempotency.claim("invoice.create", input.idempotencyKey, actor.id);
      if (!claim.firstTime) {
        const prev = claim.result as { id?: string } | null;
        const inv = prev?.id ? await r.billing.findInvoice(prev.id) : null;
        if (inv) return inv;
        throw new BlockedError("DUPLICATE_SUBMIT", "errors.conflict");
      }
      if (input.encounterId) {
        const existing = await r.billing.draftForEncounter(input.encounterId);
        if (existing) {
          await r.idempotency.complete("invoice.create", input.idempotencyKey, { id: existing.id });
          return existing;
        }
      }
      const inv = await r.billing.createInvoice({ branchId: actor.branchId, patientId: input.patientId, encounterId: input.encounterId ?? null, businessDate: istDate() }, actor.id);
      const charges = await r.billing.pendingCharges(input.encounterId ? { encounterId: input.encounterId } : { patientId: input.patientId });
      await r.billing.attachCharges(charges.map((c) => c.id), inv.id);
      const saved = await this.recalc(r, inv, 0, null, null);
      await r.idempotency.complete("invoice.create", input.idempotencyKey, { id: inv.id });
      await r.audit.append(actor, { action: "invoice.draft", entity: "Invoice", entityId: inv.id, after: { charges: charges.length } });
      return saved;
    });
  }

  async get(id: string) {
    const inv = await this.repos.billing.findInvoice(id);
    if (!inv) throw new NotFoundError("invoice");
    const [payments, refunds, credits] = await Promise.all([
      this.repos.billing.paymentsForInvoice(id),
      this.repos.billing.refundsForInvoice(id),
      this.repos.billing.creditNotesForInvoice(id),
    ]);
    return { invoice: inv, payments, refunds, credits };
  }

  /** Price comes from the catalogue on the server, never from the browser. */
  async addServiceLine(actor: Actor, input: { invoiceId: string; serviceItemId: string; quantity: number }) {
    return this.uow.run(async (r) => {
      const inv = await r.billing.lockInvoice(input.invoiceId);
      if (!inv) throw new NotFoundError("invoice");
      sameBranchOrNotFound(actor, inv.branchId, "invoice");
      if (inv.status !== "DRAFT") throw new BlockedError("INVOICE_FINAL", "errors.immutable");
      if (!inv.encounterId) throw new BlockedError("NO_ENCOUNTER", "v.billing.noEncounter");
      const item = await r.billing.findServiceItem(input.serviceItemId);
      if (!item || !item.active) throw new NotFoundError("service");
      const charge = await this.addChargeInTx(r, actor, {
        encounterId: inv.encounterId, patientId: inv.patientId, category: item.category, description: item.name, quantity: input.quantity,
        unitPricePaise: item.pricePaise, serviceItemId: item.id, hsnSac: item.hsnSac, sourceType: "manual", sourceId: crypto.randomUUID(),
      });
      await r.billing.attachCharges([charge.id], inv.id);
      const saved = await this.recalc(r, inv, inv.discountPaise, inv.discountReason, inv.buyerGstin);
      await r.audit.append(actor, { action: "invoice.line.add", entity: "Invoice", entityId: inv.id, after: { item: item.code, quantity: input.quantity } });
      return saved;
    });
  }

  async removeCharge(actor: Actor, input: { invoiceId: string; chargeId: string; reason: string }) {
    return this.uow.run(async (r) => {
      const inv = await r.billing.lockInvoice(input.invoiceId);
      if (!inv) throw new NotFoundError("invoice");
      sameBranchOrNotFound(actor, inv.branchId, "invoice");
      if (inv.status !== "DRAFT") throw new BlockedError("INVOICE_FINAL", "errors.immutable");
      const charge = await r.billing.findCharge(input.chargeId);
      if (!charge || charge.invoiceId !== inv.id) throw new NotFoundError("charge");
      await r.billing.cancelCharge(charge.id);
      const subtotal = (await r.billing.chargesForInvoice(inv.id)).reduce((a, c) => a + c.quantity * c.unitPricePaise, 0);
      const saved = await this.recalc(r, inv, Math.min(inv.discountPaise, subtotal), inv.discountReason, inv.buyerGstin);
      await r.audit.append(actor, { action: "invoice.line.remove", entity: "Invoice", entityId: inv.id, before: charge, reason: input.reason });
      return saved;
    });
  }

  /** Block: above the bill or the role's limit. Warn: above the usual limit. */
  async setDiscount(actor: Actor, input: { invoiceId: string; version: number; discount: number; reason?: string; buyerGstin?: string; acknowledgedWarnings: AcknowledgedWarning[] }) {
    const inv = await this.repos.billing.findInvoice(input.invoiceId);
    if (!inv) throw new NotFoundError("invoice");
    if (inv.status !== "DRAFT") throw new BlockedError("INVOICE_FINAL", "errors.immutable");
    const settings = await this.settings.get("billing");
    if (input.discount > inv.subtotalPaise) throw new BlockedError("DISCOUNT_ABOVE_BILL", "v.billing.discountAboveBill", "discount");
    const bp = inv.subtotalPaise === 0 ? 0 : Math.ceil((input.discount * 10_000) / inv.subtotalPaise);
    const roleLimit = Math.max(0, ...(actor.roleKeys ?? []).map((k) => settings.discountLimitBp[k] ?? 0), actor.permissions.has("*") ? 10_000 : 0);
    if (input.discount > 0 && !actor.permissions.has("invoice.discount")) throw new BlockedError("NO_DISCOUNT_PERMISSION", "errors.forbidden", "discount");
    if (bp > roleLimit) throw new BlockedError("DISCOUNT_ABOVE_ROLE_LIMIT", "v.billing.discountAboveRole", "discount", { percent: roleLimit / 100 });
    if (input.discount > 0 && !input.reason) throw new BlockedError("REASON_REQUIRED", "v.reason.required", "reason");
    const warnings: Warning[] = bp > settings.usualDiscountBp ? [{ code: "DISCOUNT_ABOVE_USUAL", message: "w.billing.discountAboveUsual", params: { percent: settings.usualDiscountBp / 100 } }] : [];
    const acks = requireAcknowledged(warnings, input.acknowledgedWarnings);
    return this.uow.run(async (r) => {
      const locked = await r.billing.lockInvoice(inv.id);
      if (!locked || locked.version !== input.version) throw new BlockedError("STALE_VERSION", "errors.staleVersion");
      const saved = await this.recalc(r, locked, input.discount, input.discount > 0 ? (input.reason ?? null) : null, input.buyerGstin ?? null);
      await r.audit.append(actor, { action: "invoice.discount", entity: "Invoice", entityId: inv.id, before: { discount: inv.discountPaise }, after: { discount: input.discount }, reason: [input.reason, reasonsText(acks)].filter(Boolean).join("; ") || null });
      return saved;
    });
  }

  /** Final invoices are never edited or deleted (enforced in the database). */
  async finalize(actor: Actor, input: { invoiceId: string; version: number; acknowledgedWarnings: AcknowledgedWarning[] }) {
    const inv = await this.repos.billing.findInvoice(input.invoiceId);
    if (!inv) throw new NotFoundError("invoice");
    sameBranchOrNotFound(actor, inv.branchId, "invoice");
    if (inv.status !== "DRAFT") throw new BlockedError("INVOICE_FINAL", "errors.immutable");
    if (inv.lines.length === 0) throw new BlockedError("EMPTY_BILL", "v.billing.empty");
    const olderDues = await this.patientDuesVia(this.repos.billing, null, [inv.patientId], inv.id);
    const acks = requireAcknowledged(olderDues > 0 ? [{ code: "UNPAID_OLDER_BILL", message: "w.billing.olderDues", params: { amount: formatPaise(olderDues) } }] : [], input.acknowledgedWarnings);
    return this.uow.run(async (r) => {
      const locked = await r.billing.lockInvoice(inv.id);
      if (!locked || locked.version !== input.version) throw new BlockedError("STALE_VERSION", "errors.staleVersion");
      // Recompute once more on the server so the stored totals are always consistent.
      const recalculated = await this.recalc(r, locked, locked.discountPaise, locked.discountReason, locked.buyerGstin);
      const settings = await this.settings.get("billing", r);
      const fy = financialYear(istDate());
      const number = `${settings.invoicePrefix}-${fy}-${String(await r.counters.next("invoice", fy)).padStart(6, "0")}`;
      const final = await r.billing.finalize(inv.id, recalculated.version, number, actor.id, new Date());
      await r.billing.markChargesBilled(inv.id);
      await r.audit.append(actor, { action: "invoice.finalize", entity: "Invoice", entityId: inv.id, after: { number, total: final.totalPaise }, reason: reasonsText(acks) });
      await this.notifier?.invoiceFinalized(r, final);
      return final;
    });
  }

  // ---------- payments ----------
  /**
   * Part payment, mixed modes (one payment per mode), advance and dues.
   * Block: payment above dues unless saved as advance; UPI/card without
   * reference. Every payment has an idempotency key: a double click cannot
   * charge twice.
   */
  async collect(actor: Actor, input: PaymentInput): Promise<Payment> {
    return this.uow.run(async (r) => {
      const claim = await r.idempotency.claim("payment", input.idempotencyKey, actor.id);
      if (!claim.firstTime) {
        const existing = await r.billing.paymentByKey(input.idempotencyKey);
        if (existing) return existing;
        throw new BlockedError("DUPLICATE_SUBMIT", "errors.conflict");
      }
      await r.billing.lockPatientMoney(input.patientId);
      const businessDate = istDate();
      const receiptNumber = async () => {
        const s = await this.settings.get("billing", r);
        const fy = financialYear(businessDate);
        return `${s.receiptPrefix}-${fy}-${String(await r.counters.next("receipt", fy)).padStart(6, "0")}`;
      };
      let payment: Payment;
      if (input.mode === "ADVANCE") {
        if (!input.invoiceId) throw new BlockedError("ADVANCE_NEEDS_INVOICE", "v.billing.advanceNeedsInvoice", "invoiceId");
        const balance = await r.billing.advanceBalance([input.patientId]);
        if (input.amount > balance) throw new BlockedError("ADVANCE_TOO_LOW", "v.billing.advanceTooLow", "amount", { balance: formatPaise(balance) });
      }
      if (input.invoiceId) {
        const inv = await r.billing.lockInvoice(input.invoiceId);
        if (!inv || inv.patientId !== input.patientId) throw new NotFoundError("invoice");
        sameBranchOrNotFound(actor, inv.branchId, "invoice");
        if (inv.status !== "FINAL") throw new BlockedError("INVOICE_NOT_FINAL", "v.billing.notFinal");
        // The patient pays only the patient part; the insurer part waits for the claim.
        const due = Math.max(0, dueOf(inv) - ((await this.insurerOutstanding(r, [inv.id])).get(inv.id) ?? 0));
        if (input.amount > due) {
          if (!input.asAdvance || input.mode === "ADVANCE") throw new BlockedError("PAYMENT_ABOVE_DUE", "v.billing.aboveDue", "amount", { due: formatPaise(due) });
          // Pay the due on the invoice and keep the rest as advance.
          const rest = input.amount - due;
          if (due > 0) {
            const p1 = await r.billing.createPayment({ branchId: actor.branchId, receiptNumber: await receiptNumber(), patientId: input.patientId, invoiceId: inv.id, kind: "PAYMENT", mode: input.mode, amountPaise: due, reference: input.reference ?? null, counter: input.counter, businessDate, idempotencyKey: input.idempotencyKey }, actor.id);
            if (!(await r.billing.applyPayment(inv.id, due))) throw new BlockedError("PAYMENT_ABOVE_DUE", "v.billing.aboveDue", "amount");
            await r.billing.createPayment({ branchId: actor.branchId, receiptNumber: await receiptNumber(), patientId: input.patientId, invoiceId: null, kind: "ADVANCE", mode: input.mode, amountPaise: rest, reference: input.reference ?? null, counter: input.counter, businessDate, idempotencyKey: `${input.idempotencyKey}:adv` }, actor.id);
            await r.audit.append(actor, { action: "payment.collect", entity: "Invoice", entityId: inv.id, after: { amount: input.amount, mode: input.mode, advance: rest } });
            return p1;
          }
          payment = await r.billing.createPayment({ branchId: actor.branchId, receiptNumber: await receiptNumber(), patientId: input.patientId, invoiceId: null, kind: "ADVANCE", mode: input.mode, amountPaise: rest, reference: input.reference ?? null, counter: input.counter, businessDate, idempotencyKey: input.idempotencyKey }, actor.id);
          await r.audit.append(actor, { action: "payment.advance", entity: "Patient", entityId: input.patientId, after: { amount: rest, mode: input.mode } });
          return payment;
        }
        payment = await r.billing.createPayment({ branchId: actor.branchId, receiptNumber: await receiptNumber(), patientId: input.patientId, invoiceId: inv.id, kind: "PAYMENT", mode: input.mode, amountPaise: input.amount, reference: input.reference ?? null, counter: input.counter, businessDate, idempotencyKey: input.idempotencyKey }, actor.id);
        if (!(await r.billing.applyPayment(inv.id, input.amount))) throw new BlockedError("PAYMENT_ABOVE_DUE", "v.billing.aboveDue", "amount");
        await r.audit.append(actor, { action: "payment.collect", entity: "Invoice", entityId: inv.id, after: { amount: input.amount, mode: input.mode, receipt: payment.receiptNumber } });
        return payment;
      }
      // No invoice: an advance deposit.
      if (input.mode === "ADVANCE") throw new BlockedError("ADVANCE_NEEDS_INVOICE", "v.billing.advanceNeedsInvoice", "invoiceId");
      payment = await r.billing.createPayment({ branchId: actor.branchId, receiptNumber: await receiptNumber(), patientId: input.patientId, invoiceId: null, kind: "ADVANCE", mode: input.mode, amountPaise: input.amount, reference: input.reference ?? null, counter: input.counter, businessDate, idempotencyKey: input.idempotencyKey }, actor.id);
      await r.audit.append(actor, { action: "payment.advance", entity: "Patient", entityId: input.patientId, after: { amount: input.amount, mode: input.mode, receipt: payment.receiptNumber } });
      return payment;
    });
  }

  /** Block: refund above the amount paid (or above the advance balance). */
  async refund(actor: Actor, input: RefundInput) {
    return this.uow.run(async (r) => {
      const claim = await r.idempotency.claim("refund", input.idempotencyKey, actor.id);
      if (!claim.firstTime) {
        const existing = await r.billing.refundByKey(input.idempotencyKey);
        if (existing) return existing;
        throw new BlockedError("DUPLICATE_SUBMIT", "errors.conflict");
      }
      await r.billing.lockPatientMoney(input.patientId);
      const businessDate = istDate();
      const fy = financialYear(businessDate);
      const number = `RFD-${fy}-${String(await r.counters.next("refund", fy)).padStart(6, "0")}`;
      if (input.invoiceId) {
        const inv = await r.billing.lockInvoice(input.invoiceId);
        if (!inv || inv.patientId !== input.patientId) throw new NotFoundError("invoice");
        sameBranchOrNotFound(actor, inv.branchId, "invoice");
        // Insurer money is not refunded to the patient.
        const refundable = inv.paidPaise - inv.refundedPaise - (await r.billing.insurerPaid(inv.id));
        if (input.amount > refundable) throw new BlockedError("REFUND_ABOVE_PAID", "v.billing.refundAbovePaid", "amount", { paid: formatPaise(Math.max(0, refundable)) });
        const refund = await r.billing.createRefund({ branchId: actor.branchId, number, patientId: input.patientId, invoiceId: inv.id, paymentId: null, mode: input.mode, amountPaise: input.amount, reference: input.reference ?? null, reason: input.reason, fromAdvance: false, counter: input.counter, businessDate, idempotencyKey: input.idempotencyKey }, actor.id);
        if (!(await r.billing.applyRefund(inv.id, input.amount))) throw new BlockedError("REFUND_ABOVE_PAID", "v.billing.refundAbovePaid", "amount");
        await r.audit.append(actor, { action: "invoice.refund", entity: "Invoice", entityId: inv.id, after: { amount: input.amount, number }, reason: input.reason });
        return refund;
      }
      const balance = await r.billing.advanceBalance([input.patientId]);
      if (input.amount > balance) throw new BlockedError("REFUND_ABOVE_ADVANCE", "v.billing.advanceTooLow", "amount", { balance: formatPaise(balance) });
      const refund = await r.billing.createRefund({ branchId: actor.branchId, number, patientId: input.patientId, invoiceId: null, paymentId: null, mode: input.mode, amountPaise: input.amount, reference: input.reference ?? null, reason: input.reason, fromAdvance: true, counter: input.counter, businessDate, idempotencyKey: input.idempotencyKey }, actor.id);
      await r.audit.append(actor, { action: "advance.refund", entity: "Patient", entityId: input.patientId, after: { amount: input.amount, number }, reason: input.reason });
      return refund;
    });
  }

  /** Corrections to a final invoice go through a credit note with a reason. */
  async creditNote(actor: Actor, input: { invoiceId: string; amount: number; reason: string }) {
    return this.uow.run((r) => this.creditNoteInTx(r, actor, input));
  }

  /** Same as creditNote, inside the caller's transaction. */
  async creditNoteInTx(tx: unknown, actor: Actor, input: { invoiceId: string; amount: number; reason: string }) {
    const r = tx as Repos;
    {
      const inv = await r.billing.lockInvoice(input.invoiceId);
      if (!inv) throw new NotFoundError("invoice");
      sameBranchOrNotFound(actor, inv.branchId, "invoice");
      if (inv.status !== "FINAL") throw new BlockedError("INVOICE_NOT_FINAL", "v.billing.notFinal");
      if (input.amount > inv.totalPaise - inv.creditedPaise) throw new BlockedError("CREDIT_ABOVE_TOTAL", "v.billing.creditAboveTotal", "amount");
      const fy = financialYear(istDate());
      const number = `CN-${fy}-${String(await r.counters.next("credit-note", fy)).padStart(6, "0")}`;
      const cn = await r.billing.createCreditNote({ branchId: actor.branchId, number, invoiceId: inv.id, amountPaise: input.amount, reason: input.reason }, actor.id);
      if (!(await r.billing.applyCredit(inv.id, input.amount))) throw new BlockedError("CREDIT_ABOVE_TOTAL", "v.billing.creditAboveTotal", "amount");
      await r.audit.append(actor, { action: "invoice.credit", entity: "Invoice", entityId: inv.id, after: { amount: input.amount, number }, reason: input.reason });
      return cn;
    }
  }

  /**
   * Creates and finalises an invoice for all pending charges of an encounter
   * inside the caller's transaction (pharmacy counter sales: stock and bill
   * commit together or not at all).
   */
  async invoiceEncounterInTx(tx: unknown, actor: Actor, input: { patientId: string; encounterId: string }): Promise<Invoice> {
    const r = tx as Repos;
    const inv = await r.billing.createInvoice({ branchId: actor.branchId, patientId: input.patientId, encounterId: input.encounterId, businessDate: istDate() }, actor.id);
    const charges = await r.billing.pendingCharges({ encounterId: input.encounterId });
    if (!charges.length) throw new BlockedError("EMPTY_BILL", "v.billing.empty");
    await r.billing.attachCharges(charges.map((c) => c.id), inv.id);
    const draft = await this.recalc(r, inv, 0, null, null);
    const settings = await this.settings.get("billing", r);
    const fy = financialYear(istDate());
    const number = `${settings.invoicePrefix}-${fy}-${String(await r.counters.next("invoice", fy)).padStart(6, "0")}`;
    const final = await r.billing.finalize(inv.id, draft.version, number, actor.id, new Date());
    await r.billing.markChargesBilled(inv.id);
    await r.audit.append(actor, { action: "invoice.finalize", entity: "Invoice", entityId: inv.id, after: { number, total: final.totalPaise, source: "pharmacy" } });
    await this.notifier?.invoiceFinalized(r, final);
    return final;
  }

  advanceBalance(patientIds: string[]) {
    return this.repos.billing.advanceBalance(patientIds);
  }

  patientDues(patientIds: string[]) {
    return this.patientDuesVia(this.repos.billing, null, patientIds);
  }

  listInvoices(params: { patientId?: string; withDues?: boolean; businessDate?: IsoDate; cursor?: string; limit: number; branchId?: string }) {
    return this.repos.billing.listInvoices(params);
  }

  paymentById(id: string) {
    return this.repos.billing.paymentById(id);
  }

  paymentsForPatient(ids: string[], limit = 20) {
    return this.repos.billing.paymentsForPatient(ids, limit);
  }

  // ---------- cash closing ----------
  async cashSummary(businessDate: IsoDate, counter: string) {
    const totals = await this.repos.billing.cashTotals(businessDate, counter);
    return { ...totals, systemCash: totals.cashIn - totals.cashOut };
  }

  /** Block: closing the same counter and day twice. Warn: counted cash differs. */
  async closeCash(actor: Actor, input: { counter: string; businessDate: IsoDate; countedCash: number; acknowledgedWarnings: AcknowledgedWarning[] }) {
    if (input.businessDate > istDate()) throw new BlockedError("FUTURE_DAY", "v.date.future", "businessDate");
    const summary = await this.cashSummary(input.businessDate, input.counter);
    const diff = input.countedCash - summary.systemCash;
    const acks = requireAcknowledged(diff !== 0 ? [{ code: "CASH_DIFFERENCE", message: "w.billing.cashDifference", params: { diff: formatPaise(diff), system: formatPaise(summary.systemCash) } }] : [], input.acknowledgedWarnings);
    return this.uow.run(async (r) => {
      const c = await r.billing.createCashClosing(
        { branchId: actor.branchId, counter: input.counter, businessDate: input.businessDate, systemCashPaise: summary.systemCash, countedCashPaise: input.countedCash, differencePaise: diff, reason: reasonsText(acks) },
        actor.id,
      );
      await r.audit.append(actor, { action: "cash.close", entity: "CashClosing", entityId: c.id, after: { counter: input.counter, businessDate: input.businessDate, system: summary.systemCash, counted: input.countedCash }, reason: reasonsText(acks) });
      return { id: c.id, systemCash: summary.systemCash, difference: diff };
    });
  }

  cashClosings(businessDate: IsoDate) {
    return this.repos.billing.cashClosings(businessDate);
  }

  /** Helper for payment modes needing a reference. */
  static needsReference(mode: PaymentMode) {
    return mode === "UPI" || mode === "CARD";
  }
}
