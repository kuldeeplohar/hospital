import type { TenantDbOrTx } from "@/shared/db/tenant";
import type { Prisma } from "@/generated/tenant/client";
import { dateToDb, dbToDate } from "@/shared/dates";
import { BlockedError, StaleVersionError, isCheckViolation, isUniqueViolation } from "@/shared/errors";
import type { Batch, Item } from "../domain/types";
import type { PharmacyRepository } from "./pharmacy.repository";

const toItem = (r: Prisma.ItemGetPayload<object>): Item => ({
  id: r.id, code: r.code, kind: r.kind as Item["kind"], name: r.name, genericName: r.genericName, form: r.form, strength: r.strength, unit: r.unit,
  hsnCode: r.hsnCode, taxRateBp: r.taxRateBp, rxOnly: r.rxOnly, reorderLevel: r.reorderLevel, active: r.active, version: r.version,
});
const toBatch = (r: Prisma.StockBatchGetPayload<object>): Batch => ({
  id: r.id, itemId: r.itemId, batchNo: r.batchNo, expiryDate: r.expiryDate ? dbToDate(r.expiryDate) : null, mfgDate: r.mfgDate ? dbToDate(r.mfgDate) : null,
  mrpPaise: r.mrpPaise, salePricePaise: r.salePricePaise, costPaise: r.costPaise, quantity: r.quantity, createdAt: r.createdAt,
});

export class PrismaPharmacyRepository implements PharmacyRepository {
  constructor(private readonly db: TenantDbOrTx) {}

  async items({ q, kind, activeOnly }: { q?: string; kind?: "MEDICINE" | "GENERAL"; activeOnly?: boolean }) {
    const rows = await this.db.item.findMany({
      where: {
        ...(kind ? { kind } : {}), ...(activeOnly ? { active: true } : {}),
        ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" as const } }, { code: { contains: q.toUpperCase() } }, { genericName: { contains: q, mode: "insensitive" as const } }] } : {}),
      },
      orderBy: { name: "asc" },
      take: 200,
    });
    return rows.map(toItem);
  }
  async findItem(id: string) {
    const r = await this.db.item.findUnique({ where: { id } });
    return r ? toItem(r) : null;
  }
  async saveItem(data: Omit<Item, "id" | "version"> & { id?: string; version?: number }, actorId: string) {
    const { id, version, ...rest } = data;
    try {
      if (id) {
        const res = await this.db.item.updateMany({ where: { id, version: version ?? -1 }, data: { ...rest, version: { increment: 1 } } });
        if (res.count === 0) throw new StaleVersionError();
        return toItem(await this.db.item.findUniqueOrThrow({ where: { id } }));
      }
      return toItem(await this.db.item.create({ data: { ...rest, createdBy: actorId } }));
    } catch (e) {
      if (isUniqueViolation(e)) throw new BlockedError("CODE_EXISTS", "v.billing.codeExists", "code");
      throw e;
    }
  }
  suppliers() {
    return this.db.supplier.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, phone: true, gstin: true } });
  }
  createSupplier(data: { name: string; phone: string | null; gstin: string | null; address: string | null }, actorId: string) {
    return this.db.supplier.create({ data: { ...data, createdBy: actorId }, select: { id: true } });
  }
  async stock({ q, kind }: { q?: string; kind?: "MEDICINE" | "GENERAL" }) {
    const items = await this.items({ q, kind, activeOnly: true });
    if (!items.length) return [];
    const agg = await this.db.stockBatch.groupBy({ by: ["itemId"], where: { itemId: { in: items.map((i) => i.id) }, quantity: { gt: 0 } }, _sum: { quantity: true }, _min: { expiryDate: true } });
    const m = new Map(agg.map((a) => [a.itemId, a]));
    return items.map((i) => ({ ...i, totalQuantity: m.get(i.id)?._sum.quantity ?? 0, nearestExpiry: m.get(i.id)?._min.expiryDate ? dbToDate(m.get(i.id)!._min.expiryDate!) : null }));
  }
  async batchesForItem(itemId: string, branchId: string) {
    return (await this.db.stockBatch.findMany({ where: { itemId, branchId }, orderBy: [{ expiryDate: "asc" }, { createdAt: "asc" }] })).map(toBatch);
  }
  async lockBatchesForItem(itemId: string, branchId: string) {
    await this.db.$queryRaw`SELECT id FROM "StockBatch" WHERE "itemId" = ${itemId}::uuid AND "branchId" = ${branchId}::uuid ORDER BY id FOR UPDATE`;
    return this.batchesForItem(itemId, branchId);
  }
  async lockBatch(batchId: string) {
    await this.db.$queryRaw`SELECT id FROM "StockBatch" WHERE id = ${batchId}::uuid FOR UPDATE`;
    const r = await this.db.stockBatch.findUnique({ where: { id: batchId } });
    return r ? toBatch(r) : null;
  }
  async upsertBatch(d: Parameters<PharmacyRepository["upsertBatch"]>[0], actorId: string) {
    try {
      await this.db.$executeRaw`
        INSERT INTO "StockBatch" (id, "branchId", "itemId", "batchNo", "expiryDate", "mfgDate", "mrpPaise", "salePricePaise", "costPaise", quantity, "createdBy", "createdAt", "updatedAt")
        VALUES (gen_random_uuid(), ${d.branchId}::uuid, ${d.itemId}::uuid, ${d.batchNo}, ${d.expiryDate ? dateToDb(d.expiryDate) : null}::date, ${d.mfgDate ? dateToDb(d.mfgDate) : null}::date, ${d.mrpPaise}, ${d.salePricePaise}, ${d.costPaise}, 0, ${actorId}, now(), now())
        ON CONFLICT ("branchId", "itemId", "batchNo") DO UPDATE SET "mrpPaise" = EXCLUDED."mrpPaise", "salePricePaise" = EXCLUDED."salePricePaise", "costPaise" = EXCLUDED."costPaise", "updatedAt" = now()`;
    } catch (e) {
      if (isCheckViolation(e)) throw new BlockedError("BATCH_INVALID", "v.pharmacy.batchInvalid", "lines");
      throw e;
    }
    const row = await this.db.stockBatch.findUniqueOrThrow({ where: { branchId_itemId_batchNo: { branchId: d.branchId, itemId: d.itemId, batchNo: d.batchNo } } });
    return (await this.lockBatch(row.id))!;
  }
  async move(d: Parameters<PharmacyRepository["move"]>[0], actorId: string) {
    try {
      await this.db.$executeRaw`UPDATE "StockBatch" SET quantity = quantity + ${d.quantity}, "updatedAt" = now() WHERE id = ${d.batchId}::uuid`;
    } catch (e) {
      if (isCheckViolation(e)) throw new BlockedError("NEGATIVE_STOCK", "v.pharmacy.aboveStock", "quantity");
      throw e;
    }
    await this.db.stockMovement.create({ data: { ...d, createdBy: actorId } });
  }
  createPurchase(d: Parameters<PharmacyRepository["createPurchase"]>[0], actorId: string) {
    const { lines, invoiceDate, ...rest } = d;
    return this.db.purchase.create({ data: { ...rest, invoiceDate: dateToDb(invoiceDate), createdBy: actorId, lines: { create: lines } }, select: { id: true } });
  }
  createSale(d: Parameters<PharmacyRepository["createSale"]>[0], actorId: string) {
    const { lines, ...rest } = d;
    return this.db.sale.create({ data: { ...rest, createdBy: actorId, lines: { create: lines } }, select: { id: true } });
  }
  saleByKey(key: string) {
    return this.db.sale.findUnique({ where: { idempotencyKey: key }, select: { id: true } });
  }
  async setSaleInvoice(saleId: string, invoiceId: string, encounterId: string) {
    await this.db.sale.update({ where: { id: saleId }, data: { invoiceId, encounterId } });
  }
  async findSale(id: string) {
    const s = await this.db.sale.findUnique({ where: { id }, include: { lines: true } });
    if (!s) return null;
    const [items, batches] = await Promise.all([
      this.db.item.findMany({ where: { id: { in: s.lines.map((l) => l.itemId) } }, select: { id: true, name: true } }),
      this.db.stockBatch.findMany({ where: { id: { in: s.lines.map((l) => l.batchId) } }, select: { id: true, batchNo: true } }),
    ]);
    return {
      id: s.id, number: s.number, patientId: s.patientId, invoiceId: s.invoiceId, totalPaise: s.totalPaise, createdAt: s.createdAt,
      lines: s.lines.map((l) => ({ id: l.id, itemId: l.itemId, itemName: items.find((i) => i.id === l.itemId)?.name ?? "", batchId: l.batchId, batchNo: batches.find((b) => b.id === l.batchId)?.batchNo ?? "", quantity: l.quantity, unitPricePaise: l.unitPricePaise, taxRateBp: l.taxRateBp, returnedQty: l.returnedQty })),
    };
  }
  async addReturned(saleLineId: string, quantity: number) {
    const n = await this.db.$executeRaw`UPDATE "SaleLine" SET "returnedQty" = "returnedQty" + ${quantity} WHERE id = ${saleLineId}::uuid AND "returnedQty" + ${quantity} <= quantity`;
    return n === 1;
  }
  recentSales(limit: number) {
    return this.db.sale.findMany({ orderBy: { createdAt: "desc" }, take: limit, select: { id: true, number: true, patientId: true, totalPaise: true, createdAt: true } });
  }
  movements(batchId: string) {
    return this.db.stockMovement.findMany({ where: { batchId }, orderBy: { createdAt: "desc" }, take: 100, select: { type: true, quantity: true, refType: true, reason: true, createdAt: true } });
  }
}
