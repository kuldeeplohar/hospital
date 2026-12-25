import type { Actor } from "@/modules/core/domain/types";
import type { CoreRepositories } from "@/modules/core/repositories/core.repository";
import { addDays, istDate, type IsoDate } from "@/shared/dates";
import { BlockedError, NotFoundError, ValidationError, type AcknowledgedWarning } from "@/shared/errors";
import type { UnitOfWork } from "@/shared/uow";
import { reasonsText, requireAcknowledged } from "@/shared/warnings";
import { checkShift, generateSlots, shiftsOverlap, type Doctor, type Slot } from "../domain/types";
import type { ScheduleRepository } from "../repositories/schedule.repository";
import type { DoctorInput, ShiftInput } from "../schemas/schedule.schemas";

/** Port to the appointments module, wired in the composition root. */
export interface BookingLookupPort {
  bookingsBetween(doctorId: string, fromDate: IsoDate, toDate: IsoDate): Promise<{ id: string; startAt: Date; endAt: Date; patientId: string | null }[]>;
}

type Repos = Pick<CoreRepositories, "audit"> & { schedule: ScheduleRepository };

export class ScheduleService {
  private bookings: BookingLookupPort | null = null;
  constructor(private readonly repos: Repos, private readonly uow: UnitOfWork<Repos>) {}

  connectBookings(port: BookingLookupPort) {
    this.bookings = port;
  }

  listDoctors(params: { activeOnly?: boolean; websiteOnly?: boolean } = {}) {
    return this.repos.schedule.listDoctors(params);
  }

  async getDoctor(id: string): Promise<Doctor> {
    const d = await this.repos.schedule.findDoctor(id);
    if (!d) throw new NotFoundError("doctor");
    return d;
  }

  doctorForStaff(staffId: string) {
    return this.repos.schedule.findDoctorByStaffId(staffId);
  }

  shifts(doctorId: string) {
    return this.repos.schedule.shifts(doctorId);
  }

  async bookingContext(doctorId: string, fromDate: IsoDate, toDate: IsoDate) {
    const [doctor, shifts, leaves, holidays] = await Promise.all([
      this.getDoctor(doctorId),
      this.repos.schedule.shifts(doctorId),
      this.repos.schedule.leaves(doctorId, fromDate, toDate),
      this.repos.schedule.holidays(fromDate, toDate),
    ]);
    return { doctor, shifts, leaves, holidays };
  }

  async saveDoctor(actor: Actor, input: DoctorInput): Promise<Doctor> {
    const data = {
      name: input.name, staffId: input.staffId ?? null, departmentId: input.departmentId ?? null, qualification: input.qualification ?? null,
      specialization: input.specialization ?? null, registrationNo: input.registrationNo ?? null, room: input.room ?? null, bio: input.bio ?? null,
      consultationFeePaise: input.consultationFee, followUpFeePaise: input.followUpFee, defaultSlotMinutes: input.defaultSlotMinutes,
      bookingWindowDays: input.bookingWindowDays, showOnWebsite: input.showOnWebsite, active: input.active,
    };
    return this.uow.run(async (r) => {
      if (input.doctorId) {
        const before = await r.schedule.findDoctor(input.doctorId);
        if (!before) throw new NotFoundError("doctor");
        const after = await r.schedule.updateDoctor(input.doctorId, input.version ?? -1, data);
        await r.audit.append(actor, { action: "doctor.update", entity: "Doctor", entityId: after.id, before, after });
        return after;
      }
      const d = await r.schedule.createDoctor(actor.branchId, data, actor.id);
      await r.audit.append(actor, { action: "doctor.create", entity: "Doctor", entityId: d.id, after: d });
      return d;
    });
  }

  async addShift(actor: Actor, input: ShiftInput) {
    const problem = checkShift({ startMinute: input.start, endMinute: input.end, slotMinutes: input.slotMinutes, breaks: input.breaks });
    if (problem) throw new ValidationError({ [problem.field]: [problem.message] });
    return this.uow.run(async (r) => {
      const doctor = await r.schedule.findDoctor(input.doctorId);
      if (!doctor) throw new NotFoundError("doctor");
      const existing = await r.schedule.shifts(input.doctorId);
      if (existing.some((s) => shiftsOverlap(s, { weekday: input.weekday, startMinute: input.start, endMinute: input.end }))) {
        throw new BlockedError("SHIFT_OVERLAP", "v.schedule.overlap", "start");
      }
      const shift = await r.schedule.addShift(
        doctor.branchId,
        { doctorId: input.doctorId, weekday: input.weekday, startMinute: input.start, endMinute: input.end, slotMinutes: input.slotMinutes, breaks: input.breaks },
        actor.id,
      );
      await r.audit.append(actor, { action: "schedule.shift.add", entity: "Doctor", entityId: input.doctorId, after: shift });
      return shift;
    });
  }

  async removeShift(actor: Actor, shiftId: string, reason: string) {
    await this.uow.run(async (r) => {
      const s = await r.schedule.findShift(shiftId);
      if (!s) throw new NotFoundError("shift");
      await r.schedule.deactivateShift(shiftId);
      await r.audit.append(actor, { action: "schedule.shift.remove", entity: "Doctor", entityId: s.doctorId, before: s, reason });
    });
  }

  /** Leave on days with bookings is a Warn; the affected patients are returned for rescheduling. */
  async addLeave(actor: Actor, input: { doctorId: string; startDate: IsoDate; endDate: IsoDate; reason?: string; acknowledgedWarnings: AcknowledgedWarning[] }) {
    const affected = this.bookings ? await this.bookings.bookingsBetween(input.doctorId, input.startDate, input.endDate) : [];
    const acks = requireAcknowledged(
      affected.length ? [{ code: "LEAVE_HAS_BOOKINGS", message: "w.schedule.leaveHasBookings", params: { count: affected.length } }] : [],
      input.acknowledgedWarnings,
    );
    const leave = await this.uow.run(async (r) => {
      const doctor = await r.schedule.findDoctor(input.doctorId);
      if (!doctor) throw new NotFoundError("doctor");
      const l = await r.schedule.addLeave(doctor.branchId, { doctorId: input.doctorId, startDate: input.startDate, endDate: input.endDate, reason: input.reason ?? null }, actor.id);
      await r.audit.append(actor, { action: "schedule.leave.add", entity: "Doctor", entityId: input.doctorId, after: l, reason: reasonsText(acks) });
      return l;
    });
    return { leave, affectedAppointmentIds: affected.map((a) => a.id) };
  }

  async cancelLeave(actor: Actor, leaveId: string, doctorId: string) {
    await this.uow.run(async (r) => {
      await r.schedule.cancelLeave(leaveId);
      await r.audit.append(actor, { action: "schedule.leave.cancel", entity: "Doctor", entityId: doctorId, after: { leaveId } });
    });
  }

  async addHoliday(actor: Actor, input: { date: IsoDate; name: string }) {
    return this.uow.run(async (r) => {
      const h = await r.schedule.addHoliday(actor.branchId, input, actor.id);
      await r.audit.append(actor, { action: "holiday.add", entity: "Holiday", entityId: h.id, after: h });
      return h;
    });
  }

  holidays(from: IsoDate = istDate(), to: IsoDate = addDays(istDate(), 365)) {
    return this.repos.schedule.holidays(from, to);
  }

  leaves(doctorId: string, from: IsoDate = istDate(), to: IsoDate = addDays(istDate(), 365)) {
    return this.repos.schedule.leaves(doctorId, from, to);
  }

  /** Free and taken slots for one doctor on one date. */
  async slots(doctorId: string, date: IsoDate, now = new Date()): Promise<Slot[]> {
    const ctx = await this.bookingContext(doctorId, date, date);
    if (!ctx.doctor.active) return [];
    if (date > addDays(istDate(now), ctx.doctor.bookingWindowDays)) return [];
    const taken = this.bookings ? await this.bookings.bookingsBetween(doctorId, date, date) : [];
    return generateSlots({ date, shifts: ctx.shifts, leaves: ctx.leaves, holidays: ctx.holidays, taken, now });
  }
}
