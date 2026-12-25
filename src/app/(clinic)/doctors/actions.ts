"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { doctorSchema, holidaySchema, leaveSchema, removeShiftSchema, shiftSchema, slotsQuerySchema } from "@/modules/schedule/schemas/schedule.schemas";
import { clinicAction } from "@/shared/action";
import { f } from "@/shared/validation/fields";

export const saveDoctorAction = clinicAction("doctor.save", { permission: "doctor.manage", schema: doctorSchema }, async (input, ctx) => {
  const d = await ctx.services.schedule.saveDoctor(ctx.actor, input);
  revalidatePath("/doctors");
  return { id: d.id, version: d.version };
});

export const addShiftAction = clinicAction("schedule.shift.add", { permission: "schedule.manage", schema: shiftSchema }, async (input, ctx) => {
  const s = await ctx.services.schedule.addShift(ctx.actor, input);
  revalidatePath(`/doctors/${input.doctorId}`);
  return { id: s.id };
});

export const removeShiftAction = clinicAction("schedule.shift.remove", { permission: "schedule.manage", schema: removeShiftSchema }, async (input, ctx) => {
  await ctx.services.schedule.removeShift(ctx.actor, input.shiftId, input.reason);
  revalidatePath("/doctors");
  return { ok: true };
});

export const addLeaveAction = clinicAction("schedule.leave.add", { permission: "schedule.manage", schema: leaveSchema }, async (input, ctx) => {
  const r = await ctx.services.schedule.addLeave(ctx.actor, input);
  revalidatePath(`/doctors/${input.doctorId}`);
  return { leaveId: r.leave.id, affected: r.affectedAppointmentIds.length };
});

export const cancelLeaveAction = clinicAction("schedule.leave.cancel", { permission: "schedule.manage", schema: z.strictObject({ leaveId: f.uuid(), doctorId: f.uuid() }) }, async (input, ctx) => {
  await ctx.services.schedule.cancelLeave(ctx.actor, input.leaveId, input.doctorId);
  revalidatePath(`/doctors/${input.doctorId}`);
  return { ok: true };
});

export const addHolidayAction = clinicAction("holiday.add", { permission: "schedule.manage", schema: holidaySchema }, async (input, ctx) => {
  await ctx.services.schedule.addHoliday(ctx.actor, input);
  revalidatePath("/doctors");
  return { ok: true };
});

export const slotsAction = clinicAction("schedule.slots", { permission: "appointment.view", schema: slotsQuerySchema, write: false }, async (input, ctx) => {
  const slots = await ctx.services.schedule.slots(input.doctorId, input.date);
  return slots.map((s) => ({ startAt: s.startAt.toISOString(), endAt: s.endAt.toISOString(), available: s.available }));
});
