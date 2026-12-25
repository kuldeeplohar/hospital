import type { TenantDbOrTx } from "@/shared/db/tenant";
import { dateToDb, dbToDate, istToUtc } from "@/shared/dates";
import { BlockedError, isCheckViolation, isExclusionViolation, isUniqueViolation } from "@/shared/errors";
import type { AttendanceRow, CommissionRow, HrRepository, SalaryRunRow } from "./hr.repository";

const toAtt = (r: { id: string; staffId: string; date: Date; checkIn: Date | null; checkOut: Date | null; version: number }): AttendanceRow => ({ ...r, date: dbToDate(r.date) });
/** A month in India: DATE bounds (from/to) and instant bounds at India midnight (fromI/toI). */
const monthRange = (month: string) => {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  return { from: new Date(Date.UTC(y, m - 1, 1)), to: new Date(Date.UTC(y, m, 1)), fromI: istToUtc(`${month}-01`, 0), toI: istToUtc(next, 0) };
};

export class PrismaHrRepository implements HrRepository {
  constructor(private readonly db: TenantDbOrTx) {}

  async addShift(data: { branchId: string; staffId: string; date: string; startMinute: number; endMinute: number }, actorId: string) {
    try {
      return await this.db.staffShift.create({ data: { ...data, date: dateToDb(data.date), createdBy: actorId }, select: { id: true } });
    } catch (e) {
      if (isExclusionViolation(e)) throw new BlockedError("SHIFT_OVERLAP", "v.schedule.overlap", "start");
      if (isCheckViolation(e)) throw new BlockedError("SHIFT_RANGE", "v.schedule.endBeforeStart", "end");
      throw e;
    }
  }
  shifts(date: string) {
    return this.db.staffShift.findMany({ where: { date: dateToDb(date) }, select: { id: true, staffId: true, startMinute: true, endMinute: true }, orderBy: { startMinute: "asc" } });
  }
  async attendance(staffId: string, date: string) {
    const r = await this.db.attendance.findUnique({ where: { staffId_date: { staffId, date: dateToDb(date) } } });
    return r ? toAtt(r) : null;
  }
  async attendanceForMonth(month: string) {
    const { from, to } = monthRange(month);
    return (await this.db.attendance.findMany({ where: { date: { gte: from, lt: to } } })).map(toAtt);
  }
  async upsertAttendance(data: { branchId: string; staffId: string; date: string; checkIn?: Date | null; checkOut?: Date | null }, actorId: string) {
    const { date, branchId, staffId, ...times } = data;
    try {
      const r = await this.db.attendance.upsert({
        where: { staffId_date: { staffId, date: dateToDb(date) } },
        create: { branchId, staffId, date: dateToDb(date), ...times, createdBy: actorId },
        update: { ...times, version: { increment: 1 } },
      });
      return toAtt(r);
    } catch (e) {
      if (isCheckViolation(e)) throw new BlockedError("CHECKOUT_BEFORE_CHECKIN", "v.hr.checkoutBeforeCheckin", "checkOut");
      throw e;
    }
  }
  async setSalary(staffId: string, monthlyPaise: number, actorId: string) {
    await this.db.salaryProfile.upsert({ where: { staffId }, create: { staffId, monthlyPaise, updatedBy: actorId }, update: { monthlyPaise, updatedBy: actorId } });
  }
  salaryProfiles() {
    return this.db.salaryProfile.findMany({ select: { staffId: true, monthlyPaise: true } });
  }
  salaryRun(staffId: string, month: string) {
    return this.db.salaryRun.findUnique({ where: { staffId_month: { staffId, month } } }) as Promise<SalaryRunRow | null>;
  }
  salaryRuns(month: string) {
    return this.db.salaryRun.findMany({ where: { month }, orderBy: { preparedAt: "asc" } }) as Promise<SalaryRunRow[]>;
  }
  async createSalaryRun(data: Omit<SalaryRunRow, "id" | "status" | "paidAt"> & { branchId: string; preparedBy: string }) {
    try {
      return (await this.db.salaryRun.create({ data })) as SalaryRunRow;
    } catch (e) {
      if (isUniqueViolation(e)) throw new BlockedError("SALARY_EXISTS", "v.hr.salaryExists");
      throw e;
    }
  }
  async paySalary(id: string, by: string, mode: string, reference: string | null) {
    const r = await this.db.salaryRun.updateMany({ where: { id, status: "PREPARED" }, data: { status: "PAID", paidBy: by, paidAt: new Date(), paymentMode: mode, reference } });
    return r.count === 1;
  }
  async setCommissionRule(data: { doctorId: string; category: string; percentBp: number }, actorId: string) {
    await this.db.commissionRule.updateMany({ where: { doctorId: data.doctorId, category: data.category, active: true }, data: { active: false } });
    await this.db.commissionRule.create({ data: { ...data, createdBy: actorId } });
  }
  commissionRules() {
    return this.db.commissionRule.findMany({ where: { active: true }, select: { id: true, doctorId: true, category: true, percentBp: true } });
  }
  async billedChargesForMonth(month: string) {
    const { fromI: from, toI: to } = monthRange(month);
    const rows = await this.db.$queryRaw<{ chargeId: string; doctorId: string; category: string; amount: bigint }[]>`
      SELECT c.id::text AS "chargeId", e."doctorId"::text AS "doctorId", c.category::text AS category, (c.quantity * c."unitPricePaise")::bigint AS amount
      FROM "Charge" c JOIN "Encounter" e ON e.id = c."encounterId" JOIN "Invoice" i ON i.id = c."invoiceId"
      WHERE c.status = 'BILLED' AND e."doctorId" IS NOT NULL AND i.status = 'FINAL' AND i."finalizedAt" >= ${from} AND i."finalizedAt" < ${to}`;
    return rows.map((r) => ({ chargeId: r.chargeId, doctorId: r.doctorId, category: r.category, amountPaise: Number(r.amount) }));
  }
  async insertCommission(d: { doctorId: string; chargeId: string; ruleId: string; month: string; basePaise: number; percentBp: number; amountPaise: number }) {
    const n = await this.db.$executeRaw`
      INSERT INTO "CommissionEntry" (id, "doctorId", "chargeId", "ruleId", month, "basePaise", "percentBp", "amountPaise", status, "createdAt")
      VALUES (gen_random_uuid(), ${d.doctorId}::uuid, ${d.chargeId}::uuid, ${d.ruleId}::uuid, ${d.month}, ${d.basePaise}, ${d.percentBp}, ${d.amountPaise}, 'ACCRUED', now())
      ON CONFLICT ("chargeId") DO NOTHING`;
    return n === 1;
  }
  async commissions(month: string): Promise<CommissionRow[]> {
    const rows = await this.db.$queryRaw<(Omit<CommissionRow, "basePaise" | "amountPaise" | "percentBp"> & { basePaise: number; amountPaise: number; percentBp: number })[]>`
      SELECT ce.id::text, ce."doctorId"::text AS "doctorId", ce."chargeId"::text AS "chargeId", ce.month, ce."basePaise", ce."percentBp", ce."amountPaise", ce.status,
        c.description AS "chargeDescription", i.number AS "invoiceNumber"
      FROM "CommissionEntry" ce JOIN "Charge" c ON c.id = ce."chargeId" LEFT JOIN "Invoice" i ON i.id = c."invoiceId"
      WHERE ce.month = ${month} ORDER BY ce."createdAt"`;
    return rows;
  }
  async markCommissionsPaid(doctorId: string, month: string) {
    const r = await this.db.commissionEntry.updateMany({ where: { doctorId, month, status: "ACCRUED" }, data: { status: "PAID", paidAt: new Date() } });
    return r.count;
  }
}
