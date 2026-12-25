"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { clinicAction } from "@/shared/action";
import { hhmmToMinutes, istDate } from "@/shared/dates";
import { f } from "@/shared/validation/fields";

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "v.date.invalid");

export const attendanceAction = clinicAction("hr.attendance", { permission: "hr.attendance", schema: z.strictObject({ staffId: f.uuid(), kind: z.enum(["IN", "OUT"]), acknowledgedWarnings: f.acknowledgedWarnings() }) }, async (input, ctx) => {
  const now = new Date();
  await ctx.services.hr.markAttendance(ctx.actor, { staffId: input.staffId, date: istDate(now), ...(input.kind === "IN" ? { checkIn: now } : { checkOut: now }), acknowledgedWarnings: input.acknowledgedWarnings });
  revalidatePath("/hr");
  return { ok: true };
});
export const shiftAction = clinicAction("hr.shift", { permission: "hr.attendance", schema: z.strictObject({ staffId: f.uuid(), date: f.isoDate(), start: f.timeHHMM(), end: f.timeHHMM() }) }, async (input, ctx) => {
  await ctx.services.hr.addShift(ctx.actor, { staffId: input.staffId, date: input.date, startMinute: hhmmToMinutes(input.start), endMinute: hhmmToMinutes(input.end) });
  revalidatePath("/hr");
  return { ok: true };
});
export const setSalaryAction = clinicAction("hr.salary.set", { permission: "hr.salary", schema: z.strictObject({ staffId: f.uuid(), monthly: f.rupees() }) }, async (input, ctx) => {
  await ctx.services.hr.setSalary(ctx.actor, input.staffId, input.monthly);
  revalidatePath("/hr");
  return { ok: true };
});
export const prepareSalaryAction = clinicAction("hr.salary.prepare", { permission: "hr.salary", schema: z.strictObject({ month }) }, async (input, ctx) => {
  const runs = await ctx.services.hr.prepareSalary(ctx.actor, input.month);
  revalidatePath("/hr");
  return { count: runs.length };
});
export const paySalaryAction = clinicAction("hr.salary.pay", { permission: "hr.salary", schema: z.strictObject({ runId: f.uuid(), mode: z.enum(["CASH", "BANK", "UPI"]), reference: f.optionalText(60) }) }, async (input, ctx) => {
  await ctx.services.hr.paySalary(ctx.actor, input);
  revalidatePath("/hr");
  return { ok: true };
});
export const commissionRuleAction = clinicAction("hr.commission.rule", { permission: "hr.commission", schema: z.strictObject({ doctorId: f.uuid(), category: z.enum(["ALL", "CONSULTATION", "PROCEDURE", "LAB", "RADIOLOGY", "PHARMACY", "OT", "BED", "NURSING", "OTHER"]), percent: z.coerce.number().min(0).max(100) }) }, async (input, ctx) => {
  await ctx.services.hr.setCommissionRule(ctx.actor, input);
  revalidatePath("/hr");
  return { ok: true };
});
export const calculateCommissionAction = clinicAction("hr.commission.calc", { permission: "hr.commission", schema: z.strictObject({ month }) }, async (input, ctx) => {
  const r = await ctx.services.hr.calculateCommissions(ctx.actor, input.month);
  revalidatePath("/hr");
  return r;
});
