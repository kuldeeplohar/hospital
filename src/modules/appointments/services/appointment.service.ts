import type { Actor } from "@/modules/core/domain/types";
import type { CoreRepositories } from "@/modules/core/repositories/core.repository";
import type { ScheduleService } from "@/modules/schedule/services/schedule.service";
import { isOnLeave, isScheduledSlot, type Doctor } from "@/modules/schedule/domain/types";
import { limits } from "@/shared/config/limits";
import { addDays, istDate, istToUtc, type IsoDate } from "@/shared/dates";
import { BlockedError, NotFoundError, type AcknowledgedWarning, type Warning } from "@/shared/errors";
import { PassThroughUnitOfWork, type UnitOfWork } from "@/shared/uow";
import { reasonsText, requireAcknowledged } from "@/shared/warnings";
import { canTransition, type Appointment, type AppointmentSource, type AppointmentStatus } from "../domain/types";
import type { AppointmentRepository } from "../repositories/appointment.repository";

type Repos = Pick<CoreRepositories, "audit" | "idempotency"> & { appointments: AppointmentRepository };

/** Port: the outbox (WhatsApp) module enqueues messages inside the same transaction. */
export interface AppointmentNotifier {
  booked(tx: unknown, appt: Appointment): Promise<void>;
  cancelled(tx: unknown, appt: Appointment): Promise<void>;
}

export class AppointmentService {
  private notifier: AppointmentNotifier | null = null;
  constructor(
    private readonly repos: Repos,
    private readonly uow: UnitOfWork<Repos & Record<string, unknown>>,
    private readonly schedule: ScheduleService,
  ) {}

  connectNotifier(n: AppointmentNotifier) {
    this.notifier = n;
  }

  /** The same service bound to repositories of an open transaction (for composing with other modules). */
  inTx(r: Repos & Record<string, unknown>): AppointmentService {
    const s = new AppointmentService(r, new PassThroughUnitOfWork(r), this.schedule);
    s.notifier = this.notifier;
    return s;
  }

  /** Block-level checks for a requested slot; recomputed at booking and at hold confirmation. */
  async validateSlot(doctorId: string, startAt: Date, now: Date): Promise<{ doctor: Doctor; endAt: Date; businessDate: IsoDate }> {
    const businessDate = istDate(startAt);
    const ctx = await this.schedule.bookingContext(doctorId, businessDate, businessDate);
    const { doctor } = ctx;
    if (!doctor.active) throw new BlockedError("DOCTOR_INACTIVE", "v.appointment.doctorInactive", "doctorId");
    if (startAt.getTime() <= now.getTime()) throw new BlockedError("PAST_TIME", "v.appointment.past", "startAt");
    if (businessDate > addDays(istDate(now), doctor.bookingWindowDays)) {
      throw new BlockedError("BEYOND_WINDOW", "v.appointment.beyondWindow", "startAt", { days: doctor.bookingWindowDays });
    }
    if (isOnLeave(businessDate, ctx.leaves)) throw new BlockedError("DOCTOR_ON_LEAVE", "v.appointment.onLeave", "startAt");
    if (ctx.holidays.some((h) => h.date === businessDate)) throw new BlockedError("HOLIDAY", "v.appointment.holiday", "startAt");
    const shift = ctx.shifts.find((s) => {
      const startMin = Math.round((startAt.getTime() - istToUtc(businessDate, 0).getTime()) / 60_000);
      return s.weekday === new Date(`${businessDate}T00:00:00Z`).getUTCDay() && startMin >= s.startMinute && startMin < s.endMinute;
    });
    const endAt = new Date(startAt.getTime() + (shift?.slotMinutes ?? doctor.defaultSlotMinutes) * 60_000);
    if (!shift || !isScheduledSlot(businessDate, startAt, endAt, ctx.shifts)) {
      throw new BlockedError("NOT_IN_SCHEDULE", "v.appointment.notInSchedule", "startAt");
    }
    return { doctor, endAt, businessDate };
  }

  async book(
    actor: Actor,
    input: { patientId: string; doctorId: string; startAt: Date; source: AppointmentSource; reason?: string; acknowledgedWarnings: AcknowledgedWarning[]; idempotencyKey: string },
    now = new Date(),
  ): Promise<Appointment> {
    const { endAt, businessDate } = await this.validateSlot(input.doctorId, input.startAt, now);
    const sameDay = await this.repos.appointments.activeForPatientOnDay(input.patientId, input.doctorId, businessDate);
    const warnings: Warning[] = sameDay.length ? [{ code: "SAME_DAY_DUPLICATE", message: "w.appointment.sameDay" }] : [];
    const acks = requireAcknowledged(warnings, input.acknowledgedWarnings);
    return this.uow.run(async (r) => {
      const claim = await r.idempotency.claim("appointment.book", input.idempotencyKey, actor.id);
      if (!claim.firstTime) {
        const prev = claim.result as { id?: string } | null;
        const existing = prev?.id ? await r.appointments.findById(prev.id) : null;
        if (existing) return existing;
        throw new BlockedError("DUPLICATE_SUBMIT", "errors.conflict");
      }
      await r.appointments.expireHolds(now, { doctorId: input.doctorId, startAt: input.startAt, endAt });
      const appt = await r.appointments.create(
        {
          branchId: actor.branchId, patientId: input.patientId, doctorId: input.doctorId, startAt: input.startAt, endAt, businessDate,
          status: "BOOKED", source: input.source, holdToken: null, holdExpiresAt: null, reason: input.reason ?? null, rescheduledFromId: null,
        },
        actor.id,
      );
      await r.appointments.logEvent(appt.id, null, "BOOKED", actor.id, reasonsText(acks));
      await r.idempotency.complete("appointment.book", input.idempotencyKey, { id: appt.id });
      await r.audit.append(actor, { action: "appointment.book", entity: "Appointment", entityId: appt.id, after: { doctorId: appt.doctorId, startAt: appt.startAt, source: appt.source }, reason: reasonsText(acks) });
      await this.notifier?.booked(r, appt);
      return appt;
    });
  }

  /** Holds a slot for 5 minutes while the patient completes booking (website/WhatsApp). */
  async hold(actor: Actor, input: { doctorId: string; startAt: Date; source: AppointmentSource }, now = new Date()) {
    const { endAt, businessDate } = await this.validateSlot(input.doctorId, input.startAt, now);
    return this.uow.run(async (r) => {
      await r.appointments.expireHolds(now, { doctorId: input.doctorId, startAt: input.startAt, endAt });
      const token = crypto.randomUUID().replace(/-/g, "");
      const appt = await r.appointments.create(
        {
          branchId: actor.branchId, patientId: null, doctorId: input.doctorId, startAt: input.startAt, endAt, businessDate, status: "HELD",
          source: input.source, holdToken: token, holdExpiresAt: new Date(now.getTime() + limits.bookingHoldMinutes * 60_000), reason: null, rescheduledFromId: null,
        },
        actor.id,
      );
      await r.appointments.logEvent(appt.id, null, "HELD", actor.id, null);
      return appt;
    });
  }

  /** Rechecks leave, holidays and past time at confirmation. */
  async confirmHold(actor: Actor, input: { holdToken: string; patientId: string }, now = new Date()) {
    const held = await this.repos.appointments.findByHoldToken(input.holdToken);
    if (!held || held.status !== "HELD") throw new BlockedError("HOLD_NOT_FOUND", "v.appointment.holdExpired");
    if (!held.holdExpiresAt || held.holdExpiresAt <= now) throw new BlockedError("HOLD_EXPIRED", "v.appointment.holdExpired");
    await this.validateSlot(held.doctorId, held.startAt, now);
    return this.uow.run(async (r) => {
      const appt = await r.appointments.transition(held.id, held.version, "HELD", "BOOKED", { patientId: input.patientId, holdToken: null, holdExpiresAt: null });
      await r.appointments.logEvent(appt.id, "HELD", "BOOKED", actor.id, null);
      await r.audit.append(actor, { action: "appointment.book", entity: "Appointment", entityId: appt.id, after: { source: appt.source } });
      await this.notifier?.booked(r, appt);
      return appt;
    });
  }

  async releaseHold(actor: Actor, holdToken: string) {
    const held = await this.repos.appointments.findByHoldToken(holdToken);
    if (!held || held.status !== "HELD") return;
    await this.uow.run(async (r) => {
      await r.appointments.transition(held.id, held.version, "HELD", "CANCELLED", { holdToken: null, holdExpiresAt: null, cancelReason: "Released" });
      await r.appointments.logEvent(held.id, "HELD", "CANCELLED", actor.id, "Released");
    });
  }

  async reschedule(actor: Actor, input: { appointmentId: string; version: number; startAt: Date; doctorId?: string; reason: string; acknowledgedWarnings: AcknowledgedWarning[] }, now = new Date()) {
    const old = await this.repos.appointments.findById(input.appointmentId);
    if (!old) throw new NotFoundError("appointment");
    if (!["BOOKED", "CONFIRMED"].includes(old.status)) throw new BlockedError("INVALID_TRANSITION", "v.appointment.invalidTransition");
    const doctorId = input.doctorId ?? old.doctorId;
    const { endAt, businessDate } = await this.validateSlot(doctorId, input.startAt, now);
    return this.uow.run(async (r) => {
      await r.appointments.transition(old.id, input.version, old.status, "CANCELLED", { cancelReason: `Rescheduled: ${input.reason}` });
      await r.appointments.logEvent(old.id, old.status, "CANCELLED", actor.id, `Rescheduled: ${input.reason}`);
      await r.appointments.expireHolds(now, { doctorId, startAt: input.startAt, endAt });
      const appt = await r.appointments.create(
        {
          branchId: old.branchId, patientId: old.patientId, doctorId, startAt: input.startAt, endAt, businessDate, status: "BOOKED",
          source: old.source, holdToken: null, holdExpiresAt: null, reason: old.reason, rescheduledFromId: old.id,
        },
        actor.id,
      );
      await r.appointments.logEvent(appt.id, null, "BOOKED", actor.id, input.reason);
      await r.audit.append(actor, { action: "appointment.reschedule", entity: "Appointment", entityId: appt.id, before: { id: old.id, startAt: old.startAt }, after: { startAt: appt.startAt }, reason: input.reason });
      await this.notifier?.booked(r, appt);
      return appt;
    });
  }

  /** Any status change goes through the state machine; invalid changes are rejected. */
  async changeStatus(actor: Actor, input: { appointmentId: string; version: number; to: AppointmentStatus; reason?: string; encounterId?: string }) {
    return this.uow.run(async (r) => {
      const appt = await r.appointments.findById(input.appointmentId);
      if (!appt) throw new NotFoundError("appointment");
      if (!canTransition(appt.status, input.to)) throw new BlockedError("INVALID_TRANSITION", "v.appointment.invalidTransition", undefined, { from: appt.status, to: input.to });
      if (input.to === "CANCELLED" && !input.reason) throw new BlockedError("REASON_REQUIRED", "v.reason.required", "reason");
      const after = await r.appointments.transition(appt.id, input.version, appt.status, input.to, {
        ...(input.to === "CANCELLED" ? { cancelReason: input.reason ?? null } : {}),
        ...(input.encounterId ? { encounterId: input.encounterId } : {}),
      });
      await r.appointments.logEvent(appt.id, appt.status, input.to, actor.id, input.reason ?? null);
      await r.audit.append(actor, { action: `appointment.${input.to.toLowerCase()}`, entity: "Appointment", entityId: appt.id, before: { status: appt.status }, after: { status: input.to }, reason: input.reason ?? null });
      if (input.to === "CANCELLED") await this.notifier?.cancelled(r, after);
      return after;
    });
  }

  get(id: string) {
    return this.repos.appointments.findById(id);
  }

  listDay(params: { businessDate: IsoDate; doctorId?: string; status?: AppointmentStatus; branchId?: string }) {
    return this.repos.appointments.listDay(params);
  }

  listForPatient(patientIds: string[], limit = 20) {
    return this.repos.appointments.listForPatient(patientIds, limit);
  }

  /** Active bookings in a date range (used by schedule for leave warnings and free slots). */
  async bookingsBetween(doctorId: string, fromDate: IsoDate, toDate: IsoDate, now = new Date()) {
    const rows = await this.repos.appointments.activeForDoctor(doctorId, istToUtc(fromDate, 0), istToUtc(addDays(toDate, 1), 0));
    return rows
      .filter((a) => a.status !== "HELD" || (a.holdExpiresAt !== null && a.holdExpiresAt > now))
      .map((a) => ({ id: a.id, startAt: a.startAt, endAt: a.endAt, patientId: a.patientId }));
  }

  /** Patients to contact for rescheduling when a doctor takes leave. */
  async affectedByLeave(doctorId: string, fromDate: IsoDate, toDate: IsoDate) {
    const rows = await this.repos.appointments.activeForDoctor(doctorId, istToUtc(fromDate, 0), istToUtc(addDays(toDate, 1), 0));
    return rows.filter((a) => a.status === "BOOKED" || a.status === "CONFIRMED");
  }

  upcomingBetween(from: Date, to: Date) {
    return this.repos.appointments.upcomingBetween(from, to, ["BOOKED", "CONFIRMED"]);
  }

  // ----- jobs -----
  expireHolds(now = new Date()) {
    return this.repos.appointments.expireHolds(now);
  }

  async markNoShows(actor: Actor, afterMinutes: number, now = new Date()) {
    const overdue = await this.repos.appointments.overdueForNoShow(new Date(now.getTime() - afterMinutes * 60_000));
    let n = 0;
    for (const a of overdue) {
      try {
        await this.changeStatus(actor, { appointmentId: a.id, version: a.version, to: "NO_SHOW", reason: "Automatic: patient did not arrive" });
        n++;
      } catch {
        // someone changed it meanwhile; skip
      }
    }
    return n;
  }
}
