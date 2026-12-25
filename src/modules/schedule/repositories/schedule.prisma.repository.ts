import type { TenantDbOrTx } from "@/shared/db/tenant";
import type { Prisma } from "@/generated/tenant/client";
import { dateToDb, dbToDate } from "@/shared/dates";
import { BlockedError, StaleVersionError, isExclusionViolation, isUniqueViolation } from "@/shared/errors";
import type { Break, Doctor, Shift } from "../domain/types";
import type { DoctorData, ScheduleRepository } from "./schedule.repository";

type DoctorRow = Prisma.DoctorGetPayload<object>;
const cleanDoctor = (r: DoctorRow): Doctor => {
  const { createdBy: _c, createdAt: _a, updatedAt: _u, ...rest } = r;
  return rest;
};
const toShift = (r: Prisma.DoctorScheduleGetPayload<object>): Shift => ({
  id: r.id, doctorId: r.doctorId, weekday: r.weekday, startMinute: r.startMinute, endMinute: r.endMinute, slotMinutes: r.slotMinutes,
  breaks: (Array.isArray(r.breaks) ? r.breaks : []) as unknown as Break[], active: r.active,
});

export class PrismaScheduleRepository implements ScheduleRepository {
  constructor(private readonly db: TenantDbOrTx) {}

  async listDoctors({ activeOnly, websiteOnly }: { activeOnly?: boolean; websiteOnly?: boolean }) {
    const rows = await this.db.doctor.findMany({
      where: { ...(activeOnly ? { active: true } : {}), ...(websiteOnly ? { showOnWebsite: true, active: true } : {}) },
      orderBy: { name: "asc" },
    });
    return rows.map(cleanDoctor);
  }
  async findDoctor(id: string) {
    const r = await this.db.doctor.findUnique({ where: { id } });
    return r ? cleanDoctor(r) : null;
  }
  async findDoctorByStaffId(staffId: string) {
    const r = await this.db.doctor.findUnique({ where: { staffId } });
    return r ? cleanDoctor(r) : null;
  }
  async createDoctor(branchId: string, data: DoctorData, actorId: string) {
    try {
      return cleanDoctor(await this.db.doctor.create({ data: { ...data, branchId, createdBy: actorId } }));
    } catch (e) {
      if (isUniqueViolation(e)) throw new BlockedError("DOCTOR_STAFF_LINKED", "v.doctor.staffLinked", "staffId");
      throw e;
    }
  }
  async updateDoctor(id: string, expectedVersion: number, data: Partial<DoctorData>) {
    const res = await this.db.doctor.updateMany({ where: { id, version: expectedVersion }, data: { ...data, version: { increment: 1 } } });
    if (res.count === 0) throw new StaleVersionError();
    return cleanDoctor(await this.db.doctor.findUniqueOrThrow({ where: { id } }));
  }
  async shifts(doctorId: string) {
    return (await this.db.doctorSchedule.findMany({ where: { doctorId, active: true }, orderBy: [{ weekday: "asc" }, { startMinute: "asc" }] })).map(toShift);
  }
  async shiftsFor(doctorIds: string[]) {
    return (await this.db.doctorSchedule.findMany({ where: { doctorId: { in: doctorIds }, active: true } })).map(toShift);
  }
  async findShift(id: string) {
    const r = await this.db.doctorSchedule.findUnique({ where: { id } });
    return r ? toShift(r) : null;
  }
  async addShift(branchId: string, data: { doctorId: string; weekday: number; startMinute: number; endMinute: number; slotMinutes: number; breaks: Break[] }, actorId: string) {
    try {
      return toShift(await this.db.doctorSchedule.create({ data: { ...data, breaks: data.breaks as unknown as Prisma.InputJsonValue, branchId, createdBy: actorId } }));
    } catch (e) {
      if (isExclusionViolation(e)) throw new BlockedError("SHIFT_OVERLAP", "v.schedule.overlap", "start");
      throw e;
    }
  }
  async deactivateShift(id: string) {
    await this.db.doctorSchedule.update({ where: { id }, data: { active: false } });
  }
  async leaves(doctorId: string, fromDate: string, toDate: string) {
    const rows = await this.db.doctorLeave.findMany({
      where: { doctorId, active: true, startDate: { lte: dateToDb(toDate) }, endDate: { gte: dateToDb(fromDate) } },
      orderBy: { startDate: "asc" },
    });
    return rows.map((r) => ({ id: r.id, doctorId: r.doctorId, startDate: dbToDate(r.startDate), endDate: dbToDate(r.endDate), reason: r.reason }));
  }
  async addLeave(branchId: string, data: { doctorId: string; startDate: string; endDate: string; reason: string | null }, actorId: string) {
    const r = await this.db.doctorLeave.create({
      data: { branchId, doctorId: data.doctorId, startDate: dateToDb(data.startDate), endDate: dateToDb(data.endDate), reason: data.reason, createdBy: actorId },
    });
    return { id: r.id, doctorId: r.doctorId, startDate: dbToDate(r.startDate), endDate: dbToDate(r.endDate), reason: r.reason };
  }
  async cancelLeave(id: string) {
    await this.db.doctorLeave.update({ where: { id }, data: { active: false } });
  }
  async holidays(fromDate: string, toDate: string) {
    const rows = await this.db.holiday.findMany({ where: { date: { gte: dateToDb(fromDate), lte: dateToDb(toDate) } }, orderBy: { date: "asc" } });
    return rows.map((r) => ({ id: r.id, date: dbToDate(r.date), name: r.name }));
  }
  async addHoliday(branchId: string, data: { date: string; name: string }, actorId: string) {
    try {
      const r = await this.db.holiday.create({ data: { branchId, date: dateToDb(data.date), name: data.name, createdBy: actorId } });
      return { id: r.id, date: dbToDate(r.date), name: r.name };
    } catch (e) {
      if (isUniqueViolation(e)) throw new BlockedError("HOLIDAY_EXISTS", "v.holiday.exists", "date");
      throw e;
    }
  }
}

