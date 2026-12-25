import type { TenantDbOrTx } from "@/shared/db/tenant";
import { addDays, dateToDb, istToUtc } from "@/shared/dates";
import type { AccountsRepository, LedgerLine } from "./accounts.repository";

const n = (v: unknown) => Number(v ?? 0);

export class PrismaAccountsRepository implements AccountsRepository {
  constructor(private readonly db: TenantDbOrTx) {}

  addExpense(data: Parameters<AccountsRepository["addExpense"]>[0], actorId: string) {
    return this.db.expense.create({ data: { ...data, date: dateToDb(data.date), createdBy: actorId }, select: { id: true } });
  }
  async payVendor(data: Parameters<AccountsRepository["payVendor"]>[0], actorId: string) {
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      INSERT INTO "VendorPayment" (id, "branchId", "supplierId", "purchaseId", date, "amountPaise", mode, reference, note, "idempotencyKey", "createdBy", "createdAt")
      VALUES (gen_random_uuid(), ${data.branchId}::uuid, ${data.supplierId}::uuid, ${data.purchaseId}::uuid, ${dateToDb(data.date)}::date, ${data.amountPaise}, ${data.mode}, ${data.reference}, ${data.note}, ${data.idempotencyKey}, ${actorId}, now())
      ON CONFLICT ("idempotencyKey") DO NOTHING RETURNING id::text`;
    if (rows[0]) return { id: rows[0].id, duplicate: false };
    const existing = await this.db.vendorPayment.findUnique({ where: { idempotencyKey: data.idempotencyKey }, select: { id: true } });
    return { id: existing!.id, duplicate: true };
  }
  async purchaseDue(purchaseId: string) {
    const p = await this.db.purchase.findUnique({ where: { id: purchaseId }, select: { totalPaise: true } });
    if (!p) return null;
    const paid = await this.db.vendorPayment.aggregate({ where: { purchaseId }, _sum: { amountPaise: true } });
    return { totalPaise: p.totalPaise, paidPaise: paid._sum.amountPaise ?? 0 };
  }
  async incomeLines(from: string, to: string): Promise<LedgerLine[]> {
    const rows = await this.db.$queryRaw<{ date: Date; t: string; id: string; label: string; amount: bigint }[]>`
      SELECT "businessDate" AS date, 'Payment' AS t, id::text, "receiptNumber" || ' ' || mode AS label, "amountPaise"::bigint AS amount
        FROM "Payment" WHERE mode <> 'ADVANCE' AND "businessDate" BETWEEN ${dateToDb(from)}::date AND ${dateToDb(to)}::date
      UNION ALL
      SELECT "businessDate", 'Refund', id::text, number || ' ' || mode, (-"amountPaise")::bigint
        FROM "Refund" WHERE "businessDate" BETWEEN ${dateToDb(from)}::date AND ${dateToDb(to)}::date
      ORDER BY 1`;
    return rows.map((r) => ({ date: r.date.toISOString().slice(0, 10), sourceType: r.t, sourceId: r.id, label: r.label, amountPaise: n(r.amount) }));
  }
  async expenseLines(from: string, to: string): Promise<LedgerLine[]> {
    // DATE columns compare with plain dates; timestamps compare with India-midnight instants.
    const f = dateToDb(from);
    const t = dateToDb(addDays(to, 1));
    const fi = istToUtc(from, 0);
    const ti = istToUtc(addDays(to, 1), 0);
    const rows = await this.db.$queryRaw<{ date: Date; t: string; id: string; label: string; amount: bigint }[]>`
      SELECT date, 'Expense' AS t, id::text, category || COALESCE(' — ' || note, '') AS label, "amountPaise"::bigint AS amount FROM "Expense" WHERE date >= ${f}::date AND date < ${t}::date
      UNION ALL
      SELECT vp.date, 'VendorPayment', vp.id::text, s.name, vp."amountPaise"::bigint FROM "VendorPayment" vp JOIN "Supplier" s ON s.id = vp."supplierId" WHERE vp.date >= ${f}::date AND vp.date < ${t}::date
      UNION ALL
      SELECT ("paidAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date, 'SalaryRun', sr.id::text, 'Salary ' || sr.month || ' — ' || st.name, sr."netPaise"::bigint
        FROM "SalaryRun" sr JOIN "Staff" st ON st.id = sr."staffId" WHERE sr.status = 'PAID' AND sr."paidAt" >= ${fi} AND sr."paidAt" < ${ti}
      UNION ALL
      SELECT (ce."paidAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date, 'CommissionEntry', ce.id::text, 'Commission ' || d.name || ' (charge ' || ce."chargeId"::text || ')', ce."amountPaise"::bigint
        FROM "CommissionEntry" ce JOIN "Doctor" d ON d.id = ce."doctorId" WHERE ce.status = 'PAID' AND ce."paidAt" >= ${fi} AND ce."paidAt" < ${ti}
      ORDER BY 1`;
    return rows.map((r) => ({ date: r.date.toISOString().slice(0, 10), sourceType: r.t, sourceId: r.id, label: r.label, amountPaise: n(r.amount) }));
  }
}
