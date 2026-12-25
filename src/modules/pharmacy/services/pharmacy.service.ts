import type { Actor } from "@/modules/core/domain/types";
import type { CoreRepositories } from "@/modules/core/repositories/core.repository";
import type { BillingService } from "@/modules/billing/services/billing.service";
import type { OpdService } from "@/modules/opd/services/opd.service";
import type { PrescriptionService } from "@/modules/prescriptions/services/prescription.service";
import type { PatientService } from "@/modules/patients/services/patient.service";
import { addDays, istDate } from "@/shared/dates";
import { BlockedError, NotFoundError, type Warning } from "@/shared/errors";
import type { UnitOfWork } from "@/shared/uow";
import { reasonsText, requireAcknowledged } from "@/shared/warnings";
import { allocateFefo, EXPIRY_WARNING_DAYS, isExpired } from "../domain/types";
import type { PharmacyRepository } from "../repositories/pharmacy.repository";
import type { ItemInput, PurchaseInput, SaleInput } from "../schemas/pharmacy.schemas";

type Repos = Pick<CoreRepositories, "audit" | "counters" | "idempotency"> & { pharmacy: PharmacyRepository };

/**
 * Stock is a ledger of movements. Sales take the earliest-expiring valid batch
 * first, lock batch rows, never sell expired stock and never go negative (the
 * database also refuses). Stock change and invoice commit together.
 */
export class PharmacyService {
  constructor(
    private readonly repos: Repos,
    private readonly uow: UnitOfWork<Repos & Record<string, unknown>>,
    private readonly billing: BillingService,
    private readonly opd: OpdService,
    private readonly prescriptions: PrescriptionService,
    private readonly patients: PatientService,
  ) {}

  items(params: { q?: string; kind?: "MEDICINE" | "GENERAL"; activeOnly?: boolean } = {}) {
    return this.repos.pharmacy.items(params);
  }
  stock(params: { q?: string; kind?: "MEDICINE" | "GENERAL" } = {}) {
    return this.repos.pharmacy.stock(params);
  }
  suppliers() {
    return this.repos.pharmacy.suppliers();
  }
  batches(itemId: string, branchId: string) {
    return this.repos.pharmacy.batchesForItem(itemId, branchId);
  }
  recentSales(limit = 30) {
    return this.repos.pharmacy.recentSales(limit);
  }
  sale(id: string) {
    return this.repos.pharmacy.findSale(id);
  }

  async saveItem(actor: Actor, input: ItemInput) {
    return this.uow.run(async (r) => {
      const item = await r.pharmacy.saveItem(
        {
          id: input.itemId, version: input.version, code: input.code, kind: input.kind, name: input.name, genericName: input.genericName ?? null, form: input.form ?? null,
          strength: input.strength ?? null, unit: input.unit, hsnCode: input.hsnCode ?? null, taxRateBp: Math.round(input.taxPercent * 100), rxOnly: input.rxOnly,
          reorderLevel: input.reorderLevel, active: input.active,
        },
        actor.id,
      );
      await r.audit.append(actor, { action: input.itemId ? "item.update" : "item.create", entity: "Item", entityId: item.id, after: item });
      return item;
    });
  }

  async createSupplier(actor: Actor, input: { name: string; phone?: string; gstin?: string; address?: string }) {
    return this.uow.run(async (r) => {
      const s = await r.pharmacy.createSupplier({ name: input.name, phone: input.phone ?? null, gstin: input.gstin ?? null, address: input.address ?? null }, actor.id);
      await r.audit.append(actor, { action: "supplier.create", entity: "Supplier", entityId: s.id });
      return s;
    });
  }

  /** Block: expiry before manufacture, selling price above MRP, already expired on arrival. */
  async purchase(actor: Actor, input: PurchaseInput) {
    const today = istDate();
    for (const [i, l] of input.lines.entries()) {
      if (l.expiryDate && l.expiryDate <= today) throw new BlockedError("EXPIRED_ON_ARRIVAL", "v.pharmacy.expired", `lines.${i}.expiryDate`);
    }
    return this.uow.run(async (r) => {
      const claim = await r.idempotency.claim("pharmacy.purchase", input.idempotencyKey, actor.id);
      if (!claim.firstTime) return claim.result as { id: string; number: string };
      const lines: { itemId: string; batchId: string; quantity: number; costPaise: number }[] = [];
      for (const l of input.lines) {
        const item = await r.pharmacy.findItem(l.itemId);
        if (!item) throw new NotFoundError("item");
        const batch = await r.pharmacy.upsertBatch({ branchId: actor.branchId, itemId: l.itemId, batchNo: l.batchNo, expiryDate: l.expiryDate ?? null, mfgDate: l.mfgDate ?? null, mrpPaise: l.mrp, salePricePaise: l.salePrice, costPaise: l.cost }, actor.id);
        lines.push({ itemId: l.itemId, batchId: batch.id, quantity: l.quantity, costPaise: l.cost });
      }
      const year = today.slice(0, 4);
      const number = `PUR-${year}-${String(await r.counters.next("purchase", year)).padStart(5, "0")}`;
      const p = await r.pharmacy.createPurchase({ branchId: actor.branchId, number, supplierId: input.supplierId, invoiceNo: input.invoiceNo, invoiceDate: input.invoiceDate, totalPaise: lines.reduce((a, l) => a + l.quantity * l.costPaise, 0), lines }, actor.id);
      for (const l of lines) await r.pharmacy.move({ branchId: actor.branchId, batchId: l.batchId, itemId: l.itemId, type: "PURCHASE", quantity: l.quantity, refType: "Purchase", refId: p.id, reason: null }, actor.id);
      const result = { id: p.id, number };
      await r.idempotency.complete("pharmacy.purchase", input.idempotencyKey, result);
      await r.audit.append(actor, { action: "pharmacy.purchase", entity: "Purchase", entityId: p.id, after: { number, lines: lines.length } });
      return result;
    });
  }

  /**
   * Counter sale. Block: expired batch, sale above stock, prescription-only
   * medicine without a signed prescription. Warn: batch expires soon.
   */
  async sell(actor: Actor, input: SaleInput) {
    const today = istDate();
    if (input.prescriptionId) {
      const rx = await this.prescriptions.get(input.prescriptionId);
      if (!rx || rx.status !== "SIGNED" || (input.patientId && rx.patientId !== input.patientId)) throw new BlockedError("RX_INVALID", "v.pharmacy.rxInvalid", "prescriptionId");
    }
    // Pre-check (outside the lock) so warnings can be shown before anything is written.
    const warnings: Warning[] = [];
    for (const [i, line] of input.lines.entries()) {
      const item = await this.repos.pharmacy.findItem(line.itemId);
      if (!item || !item.active) throw new NotFoundError("item");
      if (item.rxOnly && !input.prescriptionId) throw new BlockedError("RX_REQUIRED", "v.pharmacy.rxRequired", `lines.${i}.itemId`, { item: item.name });
      const plan = allocateFefo(await this.repos.pharmacy.batchesForItem(line.itemId, actor.branchId), line.quantity, today);
      if (plan.shortBy > 0) throw new BlockedError("ABOVE_STOCK", "v.pharmacy.aboveStock", `lines.${i}.quantity`, { item: item.name });
      const batches = await this.repos.pharmacy.batchesForItem(line.itemId, actor.branchId);
      if (plan.allocations.some((a) => { const b = batches.find((x) => x.id === a.batchId); return b?.expiryDate && b.expiryDate <= addDays(today, EXPIRY_WARNING_DAYS); })) {
        warnings.push({ code: `EXPIRES_SOON_${i}`, message: "w.pharmacy.expiresSoon", params: { item: item.name, days: EXPIRY_WARNING_DAYS } });
      }
    }
    const acks = requireAcknowledged(warnings, input.acknowledgedWarnings);
    return this.uow.run(async (r) => {
      const existing = await r.pharmacy.saleByKey(input.idempotencyKey);
      if (existing) return { id: existing.id, reused: true };
      const lines: { itemId: string; batchId: string; quantity: number; unitPricePaise: number; taxRateBp: number; name: string }[] = [];
      for (const [i, line] of input.lines.entries()) {
        const item = (await r.pharmacy.findItem(line.itemId))!;
        // Lock this item's batches, then allocate on the locked, current quantities.
        const batches = await r.pharmacy.lockBatchesForItem(line.itemId, actor.branchId);
        const plan = allocateFefo(batches, line.quantity, today);
        if (plan.shortBy > 0) throw new BlockedError("ABOVE_STOCK", "v.pharmacy.aboveStock", `lines.${i}.quantity`, { item: item.name });
        for (const a of plan.allocations) {
          const b = batches.find((x) => x.id === a.batchId)!;
          if (isExpired(b, today)) throw new BlockedError("EXPIRED_BATCH", "v.pharmacy.expired", `lines.${i}.itemId`);
          lines.push({ itemId: item.id, batchId: b.id, quantity: a.quantity, unitPricePaise: b.salePricePaise, taxRateBp: item.taxRateBp, name: `${item.name} (${b.batchNo})` });
        }
      }
      const year = today.slice(0, 4);
      const number = `PHS-${year}-${String(await r.counters.next("pharmacy-sale", year)).padStart(6, "0")}`;
      const sale = await r.pharmacy.createSale(
        { branchId: actor.branchId, number, patientId: input.patientId ?? null, prescriptionId: input.prescriptionId ?? null, encounterId: input.encounterId ?? null, totalPaise: lines.reduce((a, l) => a + l.quantity * l.unitPricePaise, 0), idempotencyKey: input.idempotencyKey, lines: lines.map(({ name: _n, ...l }) => l) },
        actor.id,
      );
      for (const l of lines) await r.pharmacy.move({ branchId: actor.branchId, batchId: l.batchId, itemId: l.itemId, type: "SALE", quantity: -l.quantity, refType: "Sale", refId: sale.id, reason: null }, actor.id);
      let invoiceId: string | null = null;
      if (input.patientId) {
        const encounterId = input.encounterId ?? (await this.opd.openEncounterInTx(r, actor, { patientId: input.patientId })).id;
        for (const [i, l] of lines.entries()) {
          await this.billing.addChargeInTx(r, actor, { encounterId, patientId: input.patientId, category: "PHARMACY", description: l.name, quantity: l.quantity, unitPricePaise: l.unitPricePaise, taxRateBp: l.taxRateBp, sourceType: "pharmacy.sale.line", sourceId: `${sale.id}:${i}` });
        }
        const inv = await this.billing.invoiceEncounterInTx(r, actor, { patientId: input.patientId, encounterId });
        invoiceId = inv.id;
        await r.pharmacy.setSaleInvoice(sale.id, inv.id, encounterId);
      }
      await r.audit.append(actor, { action: "pharmacy.sale", entity: "Sale", entityId: sale.id, after: { number, lines: lines.length }, reason: reasonsText(acks) });
      return { id: sale.id, number, invoiceId, reused: false };
    });
  }

  /** Block: return above quantity sold. Stock goes back to the same batch; the bill gets a credit note. */
  async returnSale(actor: Actor, input: { saleId: string; lines: { saleLineId: string; quantity: number }[]; reason: string }) {
    return this.uow.run(async (r) => {
      const sale = await r.pharmacy.findSale(input.saleId);
      if (!sale) throw new NotFoundError("sale");
      let credit = 0;
      for (const [i, rl] of input.lines.entries()) {
        const line = sale.lines.find((l) => l.id === rl.saleLineId);
        if (!line) throw new NotFoundError("saleLine");
        if (!(await r.pharmacy.addReturned(line.id, rl.quantity))) throw new BlockedError("RETURN_ABOVE_SOLD", "v.pharmacy.returnAboveSold", `lines.${i}.quantity`);
        await r.pharmacy.lockBatch(line.batchId);
        await r.pharmacy.move({ branchId: actor.branchId, batchId: line.batchId, itemId: line.itemId, type: "SALE_RETURN", quantity: rl.quantity, refType: "Sale", refId: sale.id, reason: input.reason }, actor.id);
        credit += rl.quantity * line.unitPricePaise + Math.round((rl.quantity * line.unitPricePaise * line.taxRateBp) / 10_000);
      }
      if (sale.invoiceId && credit > 0) await this.billing.creditNoteInTx(r, actor, { invoiceId: sale.invoiceId, amount: credit, reason: `Pharmacy return: ${input.reason}` });
      await r.audit.append(actor, { action: "pharmacy.return", entity: "Sale", entityId: sale.id, after: { lines: input.lines.length, credit }, reason: input.reason });
      return { credit };
    });
  }

  /** Stock count: the difference is written as an adjustment movement with a reason. */
  async adjust(actor: Actor, input: { batchId: string; countedQuantity: number; reason: string }) {
    return this.uow.run(async (r) => {
      const b = await r.pharmacy.lockBatch(input.batchId);
      if (!b) throw new NotFoundError("batch");
      const diff = input.countedQuantity - b.quantity;
      if (diff !== 0) await r.pharmacy.move({ branchId: actor.branchId, batchId: b.id, itemId: b.itemId, type: "ADJUSTMENT", quantity: diff, refType: "StockCount", refId: null, reason: input.reason }, actor.id);
      await r.audit.append(actor, { action: "stock.adjust", entity: "StockBatch", entityId: b.id, before: { quantity: b.quantity }, after: { quantity: input.countedQuantity }, reason: input.reason });
      return { difference: diff };
    });
  }

  /** Alerts shown on the pharmacy screen: expiring within 30 days and below reorder level. */
  async alerts(branchId: string) {
    const today = istDate();
    const stock = await this.repos.pharmacy.stock({});
    const lowStock = stock.filter((s) => s.reorderLevel > 0 && s.totalQuantity <= s.reorderLevel);
    const expiring = stock.filter((s) => s.nearestExpiry && s.nearestExpiry <= addDays(today, EXPIRY_WARNING_DAYS));
    void branchId;
    return { lowStock, expiring };
  }

  /** Medicines on the patient's latest signed prescription (for the pharmacy screen). */
  async prescriptionFor(patientId: string) {
    const ids = await this.patients.historyIds(patientId);
    return (await this.prescriptions.listForPatient(ids, 5)).find((p) => p.status === "SIGNED" && !p.supersededAt) ?? null;
  }
}
