import type { TenantDbOrTx } from "@/shared/db/tenant";
import type { Prisma } from "@/generated/tenant/client";
import { dateToDb, dbToDate } from "@/shared/dates";
import { BlockedError, StaleVersionError, isExclusionViolation } from "@/shared/errors";
import { ACTIVE_STATUSES, type Appointment, type AppointmentListItem, type AppointmentStatus } from "../domain/types";
import type { AppointmentRepository, NewAppointment } from "./appointment.repository";

type Row = Prisma.AppointmentGetPayload<object>;
const toAppt = (r: Row): Appointment => ({
  id: r.id, branchId: r.branchId, patientId: r.patientId, doctorId: r.doctorId, startAt: r.startAt, endAt: r.endAt,
  businessDate: dbToDate(r.businessDate), status: r.status, source: r.source, holdToken: r.holdToken, holdExpiresAt: r.holdExpiresAt,
  reason: r.reason, cancelReason: r.cancelReason, rescheduledFromId: r.rescheduledFromId, encounterId: r.encounterId,
  version: r.version, createdAt: r.createdAt,
});
const listInclude = { patient: { select: { name: true, uhid: true, phone: true } }, doctor: { select: { name: true } } } as const;
type ListRow = Prisma.AppointmentGetPayload<{ include: typeof listInclude }>;
const toListItem = (r: ListRow): AppointmentListItem => ({
  ...toAppt(r), patientName: r.patient?.name ?? null, patientUhid: r.patient?.uhid ?? null, patientPhone: r.patient?.phone ?? null, doctorName: r.doctor.name,
});

export class PrismaAppointmentRepository implements AppointmentRepository {
  constructor(private readonly db: TenantDbOrTx) {}

  async create(data: NewAppointment, actorId: string) {
    try {
      const r = await this.db.appointment.create({ data: { ...data, businessDate: dateToDb(data.businessDate), createdBy: actorId } });
      return toAppt(r);
    } catch (e) {
      if (isExclusionViolation(e)) throw new BlockedError("SLOT_TAKEN", "v.appointment.slotTaken", "startAt");
      throw e;
    }
  }
  async findById(id: string) {
    const r = await this.db.appointment.findUnique({ where: { id } });
    return r ? toAppt(r) : null;
  }
  async findByHoldToken(token: string) {
    const r = await this.db.appointment.findFirst({ where: { holdToken: token } });
    return r ? toAppt(r) : null;
  }
  async transition(id: string, expectedVersion: number, from: AppointmentStatus, to: AppointmentStatus, patch: Parameters<AppointmentRepository["transition"]>[4] = {}) {
    try {
      const res = await this.db.appointment.updateMany({
        where: { id, version: expectedVersion, status: from },
        data: { status: to, ...patch, version: { increment: 1 } },
      });
      if (res.count === 0) throw new StaleVersionError();
    } catch (e) {
      if (isExclusionViolation(e)) throw new BlockedError("SLOT_TAKEN", "v.appointment.slotTaken", "startAt");
      throw e;
    }
    return toAppt(await this.db.appointment.findUniqueOrThrow({ where: { id } }));
  }
  async logEvent(appointmentId: string, fromStatus: AppointmentStatus | null, toStatus: AppointmentStatus, actorId: string, reason: string | null) {
    await this.db.appointmentEvent.create({ data: { appointmentId, fromStatus, toStatus, actorId, reason } });
  }
  async expireHolds(now: Date, scope?: { doctorId: string; startAt: Date; endAt: Date }) {
    const res = await this.db.appointment.updateMany({
      where: {
        status: "HELD",
        holdExpiresAt: { lt: now },
        ...(scope ? { doctorId: scope.doctorId, startAt: { lt: scope.endAt }, endAt: { gt: scope.startAt } } : {}),
      },
      data: { status: "EXPIRED", holdToken: null, version: { increment: 1 } },
    });
    return res.count;
  }
  async activeForDoctor(doctorId: string, from: Date, to: Date) {
    return this.db.appointment.findMany({
      where: { doctorId, status: { in: ACTIVE_STATUSES }, startAt: { lt: to }, endAt: { gt: from } },
      select: { id: true, startAt: true, endAt: true, status: true, patientId: true, holdExpiresAt: true },
      orderBy: { startAt: "asc" },
    });
  }
  async activeForPatientOnDay(patientId: string, doctorId: string, businessDate: string) {
    const rows = await this.db.appointment.findMany({
      where: { patientId, doctorId, businessDate: dateToDb(businessDate), status: { in: ["BOOKED", "CONFIRMED", "CHECKED_IN", "IN_CONSULTATION"] } },
    });
    return rows.map(toAppt);
  }
  async listDay({ businessDate, doctorId, status, branchId }: { businessDate: string; doctorId?: string; status?: AppointmentStatus; branchId?: string }) {
    const rows = await this.db.appointment.findMany({
      where: { businessDate: dateToDb(businessDate), ...(branchId ? { branchId } : {}), ...(doctorId ? { doctorId } : {}), ...(status ? { status } : { status: { notIn: ["HELD", "EXPIRED"] } }) },
      include: listInclude,
      orderBy: [{ startAt: "asc" }],
      take: 500,
    });
    return rows.map(toListItem);
  }
  async listForPatient(patientIds: string[], limit: number) {
    const rows = await this.db.appointment.findMany({
      where: { patientId: { in: patientIds }, status: { notIn: ["HELD", "EXPIRED"] } },
      include: listInclude,
      orderBy: { startAt: "desc" },
      take: limit,
    });
    return rows.map(toListItem);
  }
  async overdueForNoShow(cutoff: Date) {
    const rows = await this.db.appointment.findMany({ where: { status: { in: ["BOOKED", "CONFIRMED"] }, endAt: { lt: cutoff } }, take: 500 });
    return rows.map(toAppt);
  }
  async upcomingBetween(from: Date, to: Date, statuses: AppointmentStatus[]) {
    const rows = await this.db.appointment.findMany({ where: { startAt: { gte: from, lt: to }, status: { in: statuses } }, include: listInclude, take: 1000 });
    return rows.map(toListItem);
  }
}
