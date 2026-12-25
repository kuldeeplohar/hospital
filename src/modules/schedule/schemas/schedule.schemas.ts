import { z } from "zod";
import { hhmmToMinutes } from "@/shared/dates";
import { limits } from "@/shared/config/limits";
import { f } from "@/shared/validation/fields";

export const doctorSchema = z.strictObject({
  doctorId: f.optionalUuid(),
  version: z.number().int().min(0).optional(),
  name: f.name(),
  staffId: f.optionalUuid(),
  departmentId: f.optionalUuid(),
  qualification: f.optionalText(120),
  specialization: f.optionalText(120),
  registrationNo: f.optionalText(60),
  room: f.optionalText(30),
  bio: f.notes(1000),
  consultationFee: f.rupees({ max: 10_00_000_00 }),
  followUpFee: f.rupees({ max: 10_00_000_00 }),
  defaultSlotMinutes: f.int(limits.slotMinutes.min, limits.slotMinutes.max),
  bookingWindowDays: f.int(limits.bookingWindowDays.min, limits.bookingWindowDays.max),
  showOnWebsite: z.boolean(),
  active: z.boolean(),
});
export type DoctorInput = z.output<typeof doctorSchema>;

const time = f.timeHHMM().transform(hhmmToMinutes);

export const shiftSchema = z.strictObject({
  doctorId: f.uuid(),
  weekday: f.int(0, 6),
  start: time,
  end: time,
  slotMinutes: f.int(1, 1440),
  breaks: z.array(z.strictObject({ start: time, end: time })).max(5).default([]),
});
export type ShiftInput = z.output<typeof shiftSchema>;

export const removeShiftSchema = z.strictObject({ shiftId: f.uuid(), reason: f.reason() });

export const leaveSchema = z
  .strictObject({
    doctorId: f.uuid(),
    startDate: f.isoDate(),
    endDate: f.isoDate(),
    reason: f.optionalText(200),
    acknowledgedWarnings: f.acknowledgedWarnings(),
  })
  .refine((v) => v.endDate >= v.startDate, { path: ["endDate"], message: "v.schedule.endBeforeStart" });
export const leaveFormSchema = z
  .strictObject({ startDate: f.isoDate(), endDate: f.isoDate(), reason: f.optionalText(200) })
  .refine((v) => v.endDate >= v.startDate, { path: ["endDate"], message: "v.schedule.endBeforeStart" });

export type LeaveInput = z.output<typeof leaveSchema>;

export const holidaySchema = z.strictObject({ date: f.isoDate(), name: f.text(80) });

export const slotsQuerySchema = z.strictObject({ doctorId: f.uuid(), date: f.isoDate() });
