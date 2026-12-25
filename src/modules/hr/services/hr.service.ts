import type { Actor } from "@/modules/core/domain/types";
import type { CoreRepositories } from "@/modules/core/repositories/core.repository";
import { divRound } from "@/shared/money";
import { istDate, weekdayOf } from "@/shared/dates";
import { BlockedError, ValidationError, type AcknowledgedWarning } from "@/shared/errors";
import type { UnitOfWork } from "@/shared/uow";
import { reasonsText, requireAcknowledged } from "@/shared/warnings";
import type { HrRepository } from "../repositories/hr.repository";

type Repos = Pick<CoreRepositories, "audit"> & { hr: HrRepository };

export function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Working days = days except Sundays (weekly off). */
export function workingDays(month: string): number {
  let n = 0;
  for (let d = 1; d <= daysInMonth(month); d++) if (weekdayOf(`${month}-${String(d).padStart(2, "0")}`) !== 0) n++;
  return n;
}

/** Salary: gross minus pay for absent working days (integer paise). */
export function salaryFor(monthlyPaise: number, month: string, daysPresent: number) {
  const working = workingDays(month);
  const absent = Math.max(0, working - daysPresent);
  const deductions = Math.min(monthlyPaise, divRound(monthlyPaise * absent, working));
  return { grossPaise: monthlyPaise, deductionsPaise: deductions, netPaise: monthlyPaise - deductions };
}

export class HrService {
  constructor(private readonly repos: Repos, private readonly uow: UnitOfWork<Repos>) {}

  shifts(date: string) {
    return this.repos.hr.shifts(date);
  }

  /** Block: end before start, overlapping shifts (database exclusion constraint). */
  async addShift(actor: Actor, input: { staffId: string; date: string; startMinute: number; endMinute: number }) {
    if (input.endMinute <= input.startMinute) throw new ValidationError({ end: ["v.schedule.endBeforeStart"] });
    return this.uow.run(async (r) => {
      const s = await r.hr.addShift({ branchId: actor.branchId, ...input }, actor.id);
      await r.audit.append(actor, { action: "hr.shift.add", entity: "Staff", entityId: input.staffId, after: input });
      return s;
    });
  }

  /**
   * Check-in / check-out. Block: check-out before check-in.
   * Warn: attendance changed after the month's salary was prepared.
   */
  async markAttendance(actor: Actor, input: { staffId: string; date: string; checkIn?: Date; checkOut?: Date; acknowledgedWarnings: AcknowledgedWarning[] }) {
    const existing = await this.repos.hr.attendance(input.staffId, input.date);
    const checkIn = input.checkIn ?? existing?.checkIn ?? null;
    const checkOut = input.checkOut ?? existing?.checkOut ?? null;
    if (checkOut && (!checkIn || checkOut <= checkIn)) throw new BlockedError("CHECKOUT_BEFORE_CHECKIN", "v.hr.checkoutBeforeCheckin", "checkOut");
    if ((input.checkIn && input.checkIn.getTime() > Date.now() + 60_000) || (input.checkOut && input.checkOut.getTime() > Date.now() + 60_000)) throw new ValidationError({ checkIn: ["v.time.future"] });
    const run = await this.repos.hr.salaryRun(input.staffId, input.date.slice(0, 7));
    const acks = requireAcknowledged(run ? [{ code: "SALARY_ALREADY_PREPARED", message: "w.hr.salaryPrepared" }] : [], input.acknowledgedWarnings);
    return this.uow.run(async (r) => {
      const a = await r.hr.upsertAttendance({ branchId: actor.branchId, staffId: input.staffId, date: input.date, checkIn, checkOut }, actor.id);
      await r.audit.append(actor, { action: "hr.attendance", entity: "Staff", entityId: input.staffId, before: existing, after: a, reason: reasonsText(acks) });
      return a;
    });
  }

  async setSalary(actor: Actor, staffId: string, monthlyPaise: number) {
    await this.uow.run(async (r) => {
      await r.hr.setSalary(staffId, monthlyPaise, actor.id);
      await r.audit.append(actor, { action: "hr.salary.set", entity: "Staff", entityId: staffId, after: { monthlyPaise } });
    });
  }

  /** Prepares salary for every staff member with a salary profile. Block: salary for the month already exists. */
  async prepareSalary(actor: Actor, month: string) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month > istDate().slice(0, 7)) throw new ValidationError({ month: ["v.date.invalid"] });
    const [profiles, attendance] = await Promise.all([this.repos.hr.salaryProfiles(), this.repos.hr.attendanceForMonth(month)]);
    return this.uow.run(async (r) => {
      const runs = [];
      for (const p of profiles) {
        if (await r.hr.salaryRun(p.staffId, month)) continue;
        const present = attendance.filter((a) => a.staffId === p.staffId && a.checkIn).length;
        const s = salaryFor(p.monthlyPaise, month, present);
        runs.push(await r.hr.createSalaryRun({ branchId: actor.branchId, staffId: p.staffId, month, daysInMonth: daysInMonth(month), daysPresent: present, ...s, preparedBy: actor.id }));
      }
      await r.audit.append(actor, { action: "hr.salary.prepare", entity: "SalaryRun", after: { month, count: runs.length } });
      return runs;
    });
  }

  /** Block: salary paid twice for one month. */
  async paySalary(actor: Actor, input: { runId: string; mode: string; reference?: string }) {
    return this.uow.run(async (r) => {
      if (!(await r.hr.paySalary(input.runId, actor.id, input.mode, input.reference ?? null))) throw new BlockedError("SALARY_PAID", "v.hr.salaryPaid");
      await r.audit.append(actor, { action: "hr.salary.pay", entity: "SalaryRun", entityId: input.runId, after: { mode: input.mode } });
    });
  }

  salaryRuns(month: string) {
    return this.repos.hr.salaryRuns(month);
  }

  async setCommissionRule(actor: Actor, input: { doctorId: string; category: string; percent: number }) {
    await this.uow.run(async (r) => {
      await r.hr.setCommissionRule({ doctorId: input.doctorId, category: input.category, percentBp: Math.round(input.percent * 100) }, actor.id);
      await r.audit.append(actor, { action: "hr.commission.rule", entity: "Doctor", entityId: input.doctorId, after: input });
    });
  }

  commissionRules() {
    return this.repos.hr.commissionRules();
  }

  /** One commission entry per billed charge (idempotent): always traceable to its source charge and invoice. */
  async calculateCommissions(actor: Actor, month: string) {
    const [rules, charges] = await Promise.all([this.repos.hr.commissionRules(), this.repos.hr.billedChargesForMonth(month)]);
    return this.uow.run(async (r) => {
      let created = 0;
      for (const c of charges) {
        const rule = rules.find((x) => x.doctorId === c.doctorId && x.category === c.category) ?? rules.find((x) => x.doctorId === c.doctorId && x.category === "ALL");
        if (!rule) continue;
        if (await r.hr.insertCommission({ doctorId: c.doctorId, chargeId: c.chargeId, ruleId: rule.id, month, basePaise: c.amountPaise, percentBp: rule.percentBp, amountPaise: divRound(c.amountPaise * rule.percentBp, 10_000) })) created++;
      }
      await r.audit.append(actor, { action: "hr.commission.calculate", entity: "CommissionEntry", after: { month, created } });
      return { created };
    });
  }

  commissions(month: string) {
    return this.repos.hr.commissions(month);
  }

  async payCommissions(actor: Actor, doctorId: string, month: string) {
    return this.uow.run(async (r) => {
      const n = await r.hr.markCommissionsPaid(doctorId, month);
      await r.audit.append(actor, { action: "hr.commission.pay", entity: "Doctor", entityId: doctorId, after: { month, entries: n } });
      return n;
    });
  }
}
