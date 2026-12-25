import type { TenantDbOrTx } from "@/shared/db/tenant";
import { dateToDb } from "@/shared/dates";
import type { DaySummary, ReportRepository } from "./report.repository";

const n = (v: unknown) => Number(v ?? 0);

/** Read-only aggregates. Dates are IST business days stored as DATE columns. */
export class PrismaReportRepository implements ReportRepository {
  constructor(private readonly db: TenantDbOrTx) {}

  async daySummary(date: string): Promise<DaySummary> {
    const d = dateToDb(date);
    const [enc, waiting, appts, pay, ref, dues, newP] = await Promise.all([
      this.db.encounter.count({ where: { businessDate: d } }),
      this.db.queueToken.count({ where: { businessDate: d, status: { in: ["WAITING", "CALLED"] } } }),
      this.db.appointment.groupBy({ by: ["status"], where: { businessDate: d }, _count: { _all: true } }),
      this.db.payment.groupBy({ by: ["mode"], where: { businessDate: d, mode: { not: "ADVANCE" } }, _sum: { amountPaise: true } }),
      this.db.refund.aggregate({ where: { businessDate: d }, _sum: { amountPaise: true } }),
      this.db.invoice.aggregate({ where: { status: "FINAL", duePaise: { gt: 0 } }, _sum: { duePaise: true } }),
      this.db.$queryRaw<{ c: bigint }[]>`SELECT count(*)::bigint AS c FROM "Patient" WHERE ("createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date = ${d}::date AND "mergedIntoId" IS NULL`,
    ]);
    const byMode = Object.fromEntries(pay.map((p) => [p.mode, p._sum.amountPaise ?? 0]));
    return {
      encounters: enc,
      waiting,
      appointments: Object.fromEntries(appts.map((a) => [a.status, a._count._all])),
      collectionPaise: Object.values(byMode).reduce((a, b) => a + b, 0),
      refundsPaise: ref._sum.amountPaise ?? 0,
      byMode,
      duesPaise: dues._sum.duePaise ?? 0,
      newPatients: n(newP[0]?.c),
    };
  }

  async collectionByDay(from: string, to: string) {
    const rows = await this.db.$queryRaw<{ day: Date; payments: bigint; refunds: bigint }[]>`
      SELECT d::date AS day,
        COALESCE((SELECT sum("amountPaise") FROM "Payment" p WHERE p."businessDate" = d::date AND p.mode <> 'ADVANCE'), 0)::bigint AS payments,
        COALESCE((SELECT sum("amountPaise") FROM "Refund" r WHERE r."businessDate" = d::date), 0)::bigint AS refunds
      FROM generate_series(${dateToDb(from)}::date, ${dateToDb(to)}::date, interval '1 day') d ORDER BY 1`;
    return rows.map((r) => ({ day: r.day.toISOString().slice(0, 10), paymentsPaise: n(r.payments), refundsPaise: n(r.refunds) }));
  }

  async collectionByMode(from: string, to: string) {
    const rows = await this.db.payment.groupBy({ by: ["mode"], where: { businessDate: { gte: dateToDb(from), lte: dateToDb(to) }, mode: { not: "ADVANCE" } }, _sum: { amountPaise: true } });
    return rows.map((r) => ({ mode: r.mode, amountPaise: r._sum.amountPaise ?? 0 }));
  }

  async doctorWise(from: string, to: string) {
    const rows = await this.db.$queryRaw<{ doctorId: string; doctorName: string; visits: bigint; billed: bigint }[]>`
      SELECT d.id::text AS "doctorId", d.name AS "doctorName",
        count(DISTINCT e.id)::bigint AS visits,
        COALESCE(sum(c.quantity * c."unitPricePaise") FILTER (WHERE c.status <> 'CANCELLED'), 0)::bigint AS billed
      FROM "Doctor" d
      LEFT JOIN "Encounter" e ON e."doctorId" = d.id AND e."businessDate" BETWEEN ${dateToDb(from)}::date AND ${dateToDb(to)}::date
      LEFT JOIN "Charge" c ON c."encounterId" = e.id
      GROUP BY d.id, d.name ORDER BY visits DESC`;
    return rows.map((r) => ({ doctorId: r.doctorId, doctorName: r.doctorName, visits: n(r.visits), billedPaise: n(r.billed) }));
  }

  async noShows(from: string, to: string) {
    const rows = await this.db.appointment.groupBy({ by: ["businessDate"], where: { status: "NO_SHOW", businessDate: { gte: dateToDb(from), lte: dateToDb(to) } }, _count: { _all: true }, orderBy: { businessDate: "asc" } });
    return rows.map((r) => ({ day: r.businessDate.toISOString().slice(0, 10), count: r._count._all }));
  }

  async newVsReturning(from: string, to: string) {
    const rows = await this.db.$queryRaw<{ new_p: bigint; ret_p: bigint }[]>`
      WITH v AS (SELECT DISTINCT "patientId" FROM "Encounter" WHERE "businessDate" BETWEEN ${dateToDb(from)}::date AND ${dateToDb(to)}::date),
      first AS (SELECT "patientId", min("businessDate") AS first_day FROM "Encounter" GROUP BY "patientId")
      SELECT count(*) FILTER (WHERE f.first_day >= ${dateToDb(from)}::date)::bigint AS new_p,
             count(*) FILTER (WHERE f.first_day < ${dateToDb(from)}::date)::bigint AS ret_p
      FROM v JOIN first f USING ("patientId")`;
    return { newPatients: n(rows[0]?.new_p), returningPatients: n(rows[0]?.ret_p) };
  }
}
