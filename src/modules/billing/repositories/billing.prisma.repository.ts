import type { TenantDbOrTx } from "@/shared/db/tenant";
import type { Prisma } from "@/generated/tenant/client";
import { dateToDb, dbToDate } from "@/shared/dates";
import { BlockedError, StaleVersionError, isUniqueViolation } from "@/shared/errors";
import type { Charge, Invoice, Payment, Refund, ServiceItem } from "../domain/types";
import type { BillingRepository, InvoiceListItem, NewCharge } from "./billing.repository";

type InvoiceRow = Prisma.InvoiceGetPayload<{ include: { lines: true } }>;
const toInvoice = (r: InvoiceRow): Invoice => ({
  id: r.id, branchId: r.branchId, number: r.number, patientId: r.patientId, encounterId: r.encounterId, status: r.status,
  subtotalPaise: r.subtotalPaise, discountPaise: r.discountPaise, taxPaise: r.taxPaise, totalPaise: r.totalPaise, paidPaise: r.paidPaise,
  refundedPaise: r.refundedPaise, creditedPaise: r.creditedPaise, duePaise: r.duePaise, discountReason: r.discountReason, buyerGstin: r.buyerGstin,
  placeOfSupply: r.placeOfSupply, finalizedAt: r.finalizedAt, businessDate: dbToDate(r.businessDate), version: r.version, createdAt: r.createdAt,
  lines: [...r.lines].sort((a, b) => a.sortOrder - b.sortOrder).map((l) => ({
    id: l.id, chargeId: l.chargeId, category: l.category, description: l.description, hsnSac: l.hsnSac, quantity: l.quantity, unitPricePaise: l.unitPricePaise,
    grossPaise: l.grossPaise, discountPaise: l.discountPaise, taxableValuePaise: l.taxableValuePaise, taxRateBp: l.taxRateBp, cgstPaise: l.cgstPaise,
    sgstPaise: l.sgstPaise, igstPaise: l.igstPaise, totalPaise: l.totalPaise,
  })),
});
const toCharge = (r: Prisma.ChargeGetPayload<object>): Charge => ({
  id: r.id, encounterId: r.encounterId, patientId: r.patientId, category: r.category, description: r.description, hsnSac: r.hsnSac, quantity: r.quantity,
  unitPricePaise: r.unitPricePaise, taxRateBp: r.taxRateBp, sourceType: r.sourceType, sourceId: r.sourceId, invoiceId: r.invoiceId, status: r.status, createdAt: r.createdAt,
});
const toPayment = (r: Prisma.PaymentGetPayload<object>): Payment => ({
  id: r.id, receiptNumber: r.receiptNumber, patientId: r.patientId, invoiceId: r.invoiceId, kind: r.kind, mode: r.mode, amountPaise: r.amountPaise,
  reference: r.reference, counter: r.counter, businessDate: dbToDate(r.businessDate), createdAt: r.createdAt, createdBy: r.createdBy,
});
const toRefund = (r: Prisma.RefundGetPayload<object>): Refund => ({
  id: r.id, number: r.number, patientId: r.patientId, invoiceId: r.invoiceId, mode: r.mode, amountPaise: r.amountPaise, reference: r.reference,
  reason: r.reason, fromAdvance: r.fromAdvance, businessDate: dbToDate(r.businessDate), createdAt: r.createdAt,
});
const toService = (r: Prisma.ServiceItemGetPayload<object>): ServiceItem => ({
  id: r.id, code: r.code, name: r.name, category: r.category, pricePaise: r.pricePaise, hsnSac: r.hsnSac, taxRateId: r.taxRateId, taxExempt: r.taxExempt, active: r.active, version: r.version,
});

export class PrismaBillingRepository implements BillingRepository {
  constructor(private readonly db: TenantDbOrTx) {}

  taxRates() {
    return this.db.taxRate.findMany({ orderBy: { rateBp: "asc" }, select: { id: true, name: true, rateBp: true, active: true } });
  }
  async createTaxRate(name: string, rateBp: number, actorId: string) {
    try {
      return await this.db.taxRate.create({ data: { name, rateBp, createdBy: actorId }, select: { id: true, name: true, rateBp: true, active: true } });
    } catch (e) {
      if (isUniqueViolation(e)) throw new BlockedError("TAX_EXISTS", "v.billing.taxExists", "name");
      throw e;
    }
  }
  async serviceItems(activeOnly = false) {
    return (await this.db.serviceItem.findMany({ where: activeOnly ? { active: true } : {}, orderBy: [{ category: "asc" }, { name: "asc" }] })).map(toService);
  }
  async findServiceItem(id: string) {
    const r = await this.db.serviceItem.findUnique({ where: { id } });
    return r ? toService(r) : null;
  }
  async findServiceItemByCode(code: string) {
    const r = await this.db.serviceItem.findUnique({ where: { code } });
    return r ? toService(r) : null;
  }
  async saveServiceItem(data: Omit<ServiceItem, "id" | "version"> & { id?: string; version?: number }, actorId: string) {
    const { id, version, ...rest } = data;
    try {
      if (id) {
        const res = await this.db.serviceItem.updateMany({ where: { id, version: version ?? -1 }, data: { ...rest, version: { increment: 1 } } });
        if (res.count === 0) throw new StaleVersionError();
        return toService(await this.db.serviceItem.findUniqueOrThrow({ where: { id } }));
      }
      return toService(await this.db.serviceItem.create({ data: { ...rest, createdBy: actorId } }));
    } catch (e) {
      if (isUniqueViolation(e)) throw new BlockedError("CODE_EXISTS", "v.billing.codeExists", "code");
      throw e;
    }
  }

  async addCharge(data: NewCharge, actorId: string) {
    if (data.sourceId) {
      const existing = await this.db.charge.findUnique({ where: { sourceType_sourceId: { sourceType: data.sourceType, sourceId: data.sourceId } } });
      if (existing) return toCharge(existing);
    }
    return toCharge(await this.db.charge.create({ data: { ...data, createdBy: actorId } }));
  }
  async findCharge(id: string) {
    const r = await this.db.charge.findUnique({ where: { id } });
    return r ? toCharge(r) : null;
  }
  async cancelCharge(id: string) {
    await this.db.charge.updateMany({ where: { id, status: "PENDING" }, data: { status: "CANCELLED", invoiceId: null } });
  }
  async pendingCharges({ encounterId, patientId }: { encounterId?: string; patientId?: string }) {
    const rows = await this.db.charge.findMany({
      where: { status: "PENDING", invoiceId: null, ...(encounterId ? { encounterId } : {}), ...(patientId ? { patientId } : {}) },
      orderBy: { createdAt: "asc" },
    });
    return rows.map(toCharge);
  }
  async chargesForInvoice(invoiceId: string) {
    return (await this.db.charge.findMany({ where: { invoiceId, status: { not: "CANCELLED" } }, orderBy: { createdAt: "asc" } })).map(toCharge);
  }
  async attachCharges(chargeIds: string[], invoiceId: string) {
    if (chargeIds.length) await this.db.charge.updateMany({ where: { id: { in: chargeIds }, status: "PENDING", invoiceId: null }, data: { invoiceId } });
  }
  async markChargesBilled(invoiceId: string) {
    await this.db.charge.updateMany({ where: { invoiceId, status: "PENDING" }, data: { status: "BILLED" } });
  }

  async createInvoice(data: { branchId: string; patientId: string; encounterId: string | null; businessDate: string }, actorId: string) {
    return toInvoice(await this.db.invoice.create({ data: { ...data, businessDate: dateToDb(data.businessDate), createdBy: actorId }, include: { lines: true } }));
  }
  async findInvoice(id: string) {
    const r = await this.db.invoice.findUnique({ where: { id }, include: { lines: true } });
    return r ? toInvoice(r) : null;
  }
  async lockInvoice(id: string) {
    await this.db.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${id}::uuid FOR UPDATE`;
    return this.findInvoice(id);
  }
  async draftForEncounter(encounterId: string) {
    const r = await this.db.invoice.findFirst({ where: { encounterId, status: "DRAFT" }, include: { lines: true } });
    return r ? toInvoice(r) : null;
  }
  async saveDraft(id: string, expectedVersion: number, data: Parameters<BillingRepository["saveDraft"]>[2]) {
    const res = await this.db.invoice.updateMany({
      where: { id, version: expectedVersion, status: "DRAFT" },
      data: { ...data.totals, duePaise: data.totals.totalPaise, discountReason: data.discountReason, buyerGstin: data.buyerGstin, version: { increment: 1 } },
    });
    if (res.count === 0) throw new StaleVersionError();
    await this.db.invoiceLine.deleteMany({ where: { invoiceId: id } });
    if (data.lines.length) {
      await this.db.invoiceLine.createMany({
        data: data.lines.map((l, i) => ({
          invoiceId: id, chargeId: l.chargeId, sortOrder: i, category: l.category, description: l.description, hsnSac: l.hsnSac, quantity: l.quantity,
          unitPricePaise: l.unitPricePaise, grossPaise: l.grossPaise, discountPaise: l.discountPaise, taxableValuePaise: l.taxableValuePaise, taxRateBp: l.taxRateBp,
          cgstPaise: l.cgstPaise, sgstPaise: l.sgstPaise, igstPaise: l.igstPaise, totalPaise: l.totalPaise,
        })),
      });
    }
    return (await this.findInvoice(id))!;
  }
  async finalize(id: string, expectedVersion: number, number: string, by: string, at: Date) {
    const res = await this.db.invoice.updateMany({
      where: { id, version: expectedVersion, status: "DRAFT" },
      data: { status: "FINAL", number, finalizedBy: by, finalizedAt: at, version: { increment: 1 } },
    });
    if (res.count === 0) throw new StaleVersionError();
    return (await this.findInvoice(id))!;
  }
  /** Atomic: never lets dues go below zero through a payment (concurrent double clicks included). */
  async applyPayment(invoiceId: string, amount: number) {
    const n = await this.db.$executeRaw`
      UPDATE "Invoice" SET "paidPaise" = "paidPaise" + ${amount}, "duePaise" = "duePaise" - ${amount}, version = version + 1, "updatedAt" = now()
      WHERE id = ${invoiceId}::uuid AND status = 'FINAL' AND "duePaise" >= ${amount}`;
    return n === 1;
  }
  async applyRefund(invoiceId: string, amount: number) {
    const n = await this.db.$executeRaw`
      UPDATE "Invoice" SET "refundedPaise" = "refundedPaise" + ${amount}, "duePaise" = "duePaise" + ${amount}, version = version + 1, "updatedAt" = now()
      WHERE id = ${invoiceId}::uuid AND status = 'FINAL' AND "paidPaise" - "refundedPaise" >= ${amount}`;
    return n === 1;
  }
  async applyCredit(invoiceId: string, amount: number) {
    const n = await this.db.$executeRaw`
      UPDATE "Invoice" SET "creditedPaise" = "creditedPaise" + ${amount}, "duePaise" = "duePaise" - ${amount}, version = version + 1, "updatedAt" = now()
      WHERE id = ${invoiceId}::uuid AND status = 'FINAL' AND "totalPaise" - "creditedPaise" >= ${amount}`;
    return n === 1;
  }
  async listInvoices({ patientId, withDues, businessDate, cursor, limit, branchId }: { patientId?: string; withDues?: boolean; businessDate?: string; cursor?: string; limit: number; branchId?: string }) {
    const rows = await this.db.invoice.findMany({
      where: {
        ...(branchId ? { branchId } : {}),
        ...(patientId ? { patientId } : {}),
        ...(withDues ? { status: "FINAL" as const, duePaise: { gt: 0 } } : {}),
        ...(businessDate ? { businessDate: dateToDb(businessDate) } : {}),
      },
      include: { lines: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, limit);
    const patients = await this.db.patient.findMany({ where: { id: { in: [...new Set(page.map((r) => r.patientId))] } }, select: { id: true, name: true, uhid: true } });
    const pm = new Map(patients.map((p) => [p.id, p]));
    const items: InvoiceListItem[] = page.map((r) => {
      const { lines: _l, ...inv } = toInvoice(r);
      return { ...inv, patientName: pm.get(r.patientId)?.name ?? "", patientUhid: pm.get(r.patientId)?.uhid ?? "" };
    });
    return { items, nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null };
  }
  async patientDues(patientIds: string[], excludeInvoiceId?: string) {
    const r = await this.db.invoice.aggregate({
      where: { patientId: { in: patientIds }, status: "FINAL", duePaise: { gt: 0 }, ...(excludeInvoiceId ? { id: { not: excludeInvoiceId } } : {}) },
      _sum: { duePaise: true },
    });
    return r._sum.duePaise ?? 0;
  }

  async invoiceDues(patientIds: string[], excludeInvoiceId?: string) {
    const rows = await this.db.invoice.findMany({
      where: { patientId: { in: patientIds }, status: "FINAL", duePaise: { gt: 0 }, ...(excludeInvoiceId ? { id: { not: excludeInvoiceId } } : {}) },
      select: { id: true, duePaise: true },
    });
    return rows.map((r) => ({ id: r.id, due: r.duePaise }));
  }

  async insurerPaid(invoiceId: string) {
    const r = await this.db.payment.aggregate({ where: { invoiceId, mode: "INSURANCE" }, _sum: { amountPaise: true } });
    return r._sum.amountPaise ?? 0;
  }

  async createPayment(data: Parameters<BillingRepository["createPayment"]>[0], actorId: string) {
    return toPayment(await this.db.payment.create({ data: { ...data, businessDate: dateToDb(data.businessDate), createdBy: actorId } }));
  }
  async paymentByKey(idempotencyKey: string) {
    const r = await this.db.payment.findUnique({ where: { idempotencyKey } });
    return r ? toPayment(r) : null;
  }
  async paymentById(id: string) {
    const r = await this.db.payment.findUnique({ where: { id } });
    return r ? toPayment(r) : null;
  }
  async paymentsForInvoice(invoiceId: string) {
    return (await this.db.payment.findMany({ where: { invoiceId }, orderBy: { createdAt: "asc" } })).map(toPayment);
  }
  async paymentsForPatient(patientIds: string[], limit: number) {
    return (await this.db.payment.findMany({ where: { patientId: { in: patientIds } }, orderBy: { createdAt: "desc" }, take: limit })).map(toPayment);
  }
  async createRefund(data: Parameters<BillingRepository["createRefund"]>[0], actorId: string) {
    return toRefund(await this.db.refund.create({ data: { ...data, businessDate: dateToDb(data.businessDate), createdBy: actorId } }));
  }
  async refundByKey(idempotencyKey: string) {
    const r = await this.db.refund.findUnique({ where: { idempotencyKey } });
    return r ? toRefund(r) : null;
  }
  async refundsForInvoice(invoiceId: string) {
    return (await this.db.refund.findMany({ where: { invoiceId }, orderBy: { createdAt: "asc" } })).map(toRefund);
  }
  async createCreditNote(data: { branchId: string; number: string; invoiceId: string; amountPaise: number; reason: string }, actorId: string) {
    return this.db.creditNote.create({ data: { ...data, createdBy: actorId }, select: { id: true, number: true } });
  }
  async creditNotesForInvoice(invoiceId: string) {
    return this.db.creditNote.findMany({ where: { invoiceId }, select: { id: true, number: true, amountPaise: true, reason: true, createdAt: true }, orderBy: { createdAt: "asc" } });
  }
  async lockPatientMoney(patientId: string) {
    await this.db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`money:${patientId}`}))`;
  }
  async advanceBalance(patientIds: string[]) {
    const [adv, used, refunded] = await Promise.all([
      this.db.payment.aggregate({ where: { patientId: { in: patientIds }, kind: "ADVANCE" }, _sum: { amountPaise: true } }),
      this.db.payment.aggregate({ where: { patientId: { in: patientIds }, mode: "ADVANCE" }, _sum: { amountPaise: true } }),
      this.db.refund.aggregate({ where: { patientId: { in: patientIds }, fromAdvance: true }, _sum: { amountPaise: true } }),
    ]);
    return (adv._sum.amountPaise ?? 0) - (used._sum.amountPaise ?? 0) - (refunded._sum.amountPaise ?? 0);
  }

  async cashTotals(businessDate: string, counter: string) {
    const d = dateToDb(businessDate);
    const [payments, refunds] = await Promise.all([
      this.db.payment.groupBy({ by: ["mode"], where: { businessDate: d, counter }, _sum: { amountPaise: true } }),
      this.db.refund.groupBy({ by: ["mode"], where: { businessDate: d, counter }, _sum: { amountPaise: true } }),
    ]);
    const byMode: Record<string, number> = {};
    for (const p of payments) byMode[p.mode] = (byMode[p.mode] ?? 0) + (p._sum.amountPaise ?? 0);
    for (const r of refunds) byMode[`REFUND_${r.mode}`] = r._sum.amountPaise ?? 0;
    return {
      cashIn: payments.find((p) => p.mode === "CASH")?._sum.amountPaise ?? 0,
      cashOut: refunds.find((r) => r.mode === "CASH")?._sum.amountPaise ?? 0,
      byMode,
    };
  }
  async createCashClosing(data: Parameters<BillingRepository["createCashClosing"]>[0], actorId: string) {
    try {
      return await this.db.cashClosing.create({ data: { ...data, businessDate: dateToDb(data.businessDate), createdBy: actorId }, select: { id: true } });
    } catch (e) {
      if (isUniqueViolation(e)) throw new BlockedError("ALREADY_CLOSED", "v.billing.alreadyClosed", "counter");
      throw e;
    }
  }
  async cashClosings(businessDate: string) {
    return this.db.cashClosing.findMany({
      where: { businessDate: dateToDb(businessDate) },
      select: { id: true, counter: true, systemCashPaise: true, countedCashPaise: true, differencePaise: true, reason: true, createdBy: true, createdAt: true },
    });
  }
}
