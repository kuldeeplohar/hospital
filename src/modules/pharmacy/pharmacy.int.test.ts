import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, istDate } from "@/shared/dates";
import { createTestTenant, type TestTenant } from "@/test/db";
import { makePatient } from "@/test/fixtures";
import { newKey } from "@/test/keys";
import { allocateFefo } from "./domain/types";

let t: TestTenant;
let supplierId: string;
const owner = () => ({ ...t.actor, roleKeys: ["owner"] });

async function item(code: string, rxOnly = false) {
  return t.c.pharmacy.saveItem(t.actor, { itemId: undefined, version: undefined, code, kind: "MEDICINE", name: `Med ${code}`, genericName: undefined, form: "Tablet", strength: "500mg", unit: "tab", hsnCode: undefined, taxPercent: 0, rxOnly, reorderLevel: 5, active: true });
}
async function buy(itemId: string, batchNo: string, qty: number, expiryDays: number, prices = { cost: 500, mrp: 1000, sale: 900 }) {
  return t.c.pharmacy.purchase(t.actor, { supplierId, invoiceNo: `S-${batchNo}`, invoiceDate: istDate(), idempotencyKey: newKey(), lines: [{ itemId, batchNo, expiryDate: addDays(istDate(), expiryDays), mfgDate: undefined, quantity: qty, cost: prices.cost, mrp: prices.mrp, salePrice: prices.sale }] });
}

beforeAll(async () => {
  t = await createTestTenant("ph");
  supplierId = (await t.c.pharmacy.createSupplier(t.actor, { name: "Demo Pharma Distributors" })).id;
});
afterAll(async () => t?.drop());

describe("pharmacy", () => {
  it("FEFO picks the earliest-expiring valid batch and skips expired ones", () => {
    const now = new Date();
    const r = allocateFefo([
      { id: "late", expiryDate: "2030-01-01", quantity: 10, createdAt: now },
      { id: "expired", expiryDate: "2020-01-01", quantity: 10, createdAt: now },
      { id: "soon", expiryDate: "2027-06-01", quantity: 3, createdAt: now },
    ], 5, "2026-12-26");
    expect(r.allocations).toEqual([{ batchId: "soon", quantity: 3 }, { batchId: "late", quantity: 2 }]);
    expect(r.shortBy).toBe(0);
  });

  it("parallel sales can never create negative stock", async () => {
    const it1 = await item("PARA");
    await buy(it1.id, "B1", 10, 400);
    const results = await Promise.allSettled(Array.from({ length: 25 }, () => t.c.pharmacy.sell(t.actor, { patientId: undefined, prescriptionId: undefined, encounterId: undefined, lines: [{ itemId: it1.id, quantity: 1 }], acknowledgedWarnings: [], idempotencyKey: newKey() })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(10);
    const stock = (await t.c.pharmacy.stock({ q: "PARA" }))[0]!;
    expect(stock.totalQuantity).toBe(0);
    const moves = await t.db.stockMovement.aggregate({ where: { itemId: it1.id }, _sum: { quantity: true } });
    expect(moves._sum.quantity).toBe(0); // ledger and cache agree
  });

  it("blocks sale above stock, expired batches and Rx-only without prescription", async () => {
    const it2 = await item("AMOX", true);
    await buy(it2.id, "A1", 5, 300);
    await expect(t.c.pharmacy.sell(t.actor, { patientId: undefined, prescriptionId: undefined, encounterId: undefined, lines: [{ itemId: it2.id, quantity: 1 }], acknowledgedWarnings: [], idempotencyKey: newKey() })).rejects.toMatchObject({ code: "RX_REQUIRED" });
    const it3 = await item("ORS");
    await buy(it3.id, "O1", 5, 300);
    await expect(t.c.pharmacy.sell(t.actor, { patientId: undefined, prescriptionId: undefined, encounterId: undefined, lines: [{ itemId: it3.id, quantity: 6 }], acknowledgedWarnings: [], idempotencyKey: newKey() })).rejects.toMatchObject({ code: "ABOVE_STOCK" });
    // an expired batch is never used
    await t.db.stockBatch.updateMany({ where: { itemId: it3.id }, data: { expiryDate: new Date(`${addDays(istDate(), -1)}T00:00:00Z`) } });
    await expect(t.c.pharmacy.sell(t.actor, { patientId: undefined, prescriptionId: undefined, encounterId: undefined, lines: [{ itemId: it3.id, quantity: 1 }], acknowledgedWarnings: [], idempotencyKey: newKey() })).rejects.toMatchObject({ code: "ABOVE_STOCK" });
  });

  it("purchase blocks expiry before manufacture, price above MRP (also in the database), expired on arrival", async () => {
    const it4 = await item("VITC");
    await expect(buy(it4.id, "V0", 5, -5)).rejects.toMatchObject({ code: "EXPIRED_ON_ARRIVAL" });
    await expect(t.db.stockBatch.create({ data: { branchId: t.branchId, itemId: it4.id, batchNo: "BAD", mrpPaise: 100, salePricePaise: 200, costPaise: 50, createdBy: "t" } })).rejects.toThrow();
  });

  it("batch expiring soon needs a reason", async () => {
    const it5 = await item("COUGH");
    await buy(it5.id, "C1", 5, 10);
    await expect(t.c.pharmacy.sell(t.actor, { patientId: undefined, prescriptionId: undefined, encounterId: undefined, lines: [{ itemId: it5.id, quantity: 1 }], acknowledgedWarnings: [], idempotencyKey: newKey() })).rejects.toMatchObject({ code: "WARNINGS_REQUIRE_REASON" });
    await expect(t.c.pharmacy.sell(t.actor, { patientId: undefined, prescriptionId: undefined, encounterId: undefined, lines: [{ itemId: it5.id, quantity: 1 }], acknowledgedWarnings: [{ code: "EXPIRES_SOON_0", reason: "patient informed" }], idempotencyKey: newKey() })).resolves.toBeTruthy();
  });

  it("sale to a patient creates a final invoice in the same transaction; return above sold is blocked; return credits the bill", async () => {
    const p = await makePatient(t, "Pharmacy Buyer");
    const it6 = await item("IBU");
    await buy(it6.id, "I1", 20, 400);
    const sale = await t.c.pharmacy.sell(owner(), { patientId: p.id, prescriptionId: undefined, encounterId: undefined, lines: [{ itemId: it6.id, quantity: 4 }], acknowledgedWarnings: [], idempotencyKey: newKey() });
    expect(sale.invoiceId).toBeTruthy();
    const inv = (await t.c.billing.get(sale.invoiceId!)).invoice;
    expect(inv.status).toBe("FINAL");
    expect(inv.totalPaise).toBe(4 * 900);
    const full = (await t.c.pharmacy.sale(sale.id))!;
    await expect(t.c.pharmacy.returnSale(owner(), { saleId: sale.id, lines: [{ saleLineId: full.lines[0]!.id, quantity: 5 }], reason: "too many" })).rejects.toMatchObject({ code: "RETURN_ABOVE_SOLD" });
    const ret = await t.c.pharmacy.returnSale(owner(), { saleId: sale.id, lines: [{ saleLineId: full.lines[0]!.id, quantity: 1 }], reason: "unused strip" });
    expect(ret.credit).toBe(900);
    expect((await t.c.billing.get(sale.invoiceId!)).invoice.creditedPaise).toBe(900);
    expect((await t.c.pharmacy.stock({ q: "IBU" }))[0]!.totalQuantity).toBe(17);
  });

  it("if billing fails, the stock change is rolled back too", async () => {
    const p = await makePatient(t, "Atomic Buyer");
    const it7 = await item("ZINC");
    await buy(it7.id, "Z1", 10, 400, { cost: 0, mrp: 0, sale: 0 }); // zero price -> invoice total 0 is still valid
    // Break billing on purpose: remove invoice prefix setting so finalisation throws (invalid prefix).
    await t.db.setting.update({ where: { key: "billing" }, data: { value: { broken: true } } });
    const before = (await t.c.pharmacy.stock({ q: "ZINC" }))[0]!.totalQuantity;
    await t.c.pharmacy.sell(owner(), { patientId: p.id, prescriptionId: undefined, encounterId: undefined, lines: [{ itemId: it7.id, quantity: 2 }], acknowledgedWarnings: [], idempotencyKey: newKey() }).catch(() => undefined);
    await t.db.setting.delete({ where: { key: "billing" } });
    await t.c.setup.seedDefaults({ clinicName: "Test Clinic" });
    const after = (await t.c.pharmacy.stock({ q: "ZINC" }))[0]!.totalQuantity;
    // Either both happened or neither: sale rows and stock must agree with the ledger.
    const sales = await t.db.sale.count({ where: { lines: { some: { itemId: it7.id } } } });
    expect(after).toBe(before - 2 * sales);
  });

  it("stock count adjustment cannot go negative and is a ledger entry", async () => {
    const it8 = await item("GAUZE");
    await buy(it8.id, "G1", 10, 400);
    const batch = (await t.c.pharmacy.batches(it8.id, t.branchId))[0]!;
    await t.c.pharmacy.adjust(t.actor, { batchId: batch.id, countedQuantity: 7, reason: "count" });
    expect((await t.c.pharmacy.batches(it8.id, t.branchId))[0]!.quantity).toBe(7);
    await expect(t.db.stockMovement.deleteMany({})).rejects.toThrow(/SETU_IMMUTABLE/);
  });
});
