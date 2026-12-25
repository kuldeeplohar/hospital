"use server";
import { revalidatePath } from "next/cache";
import { bookSchema, rescheduleSchema, statusChangeSchema } from "@/modules/appointments/schemas/appointment.schemas";
import { checkInSchema, tokenActionSchema, vitalsSchema, walkInTokenSchema } from "@/modules/opd/schemas/opd.schemas";
import { clinicAction } from "@/shared/action";

export const bookAppointmentAction = clinicAction("appointment.book", { permission: "appointment.create", schema: bookSchema }, async (input, ctx) => {
  const a = await ctx.services.appointments.book(ctx.actor, input);
  revalidatePath("/appointments");
  return { id: a.id };
});

export const rescheduleAppointmentAction = clinicAction("appointment.reschedule", { permission: "appointment.update", schema: rescheduleSchema }, async (input, ctx) => {
  const a = await ctx.services.appointments.reschedule(ctx.actor, input);
  revalidatePath("/appointments");
  return { id: a.id };
});

export const changeAppointmentStatusAction = clinicAction(
  "appointment.status",
  { permission: ["appointment.update", "appointment.cancel"], schema: statusChangeSchema },
  async (input, ctx) => {
    const a = await ctx.services.appointments.changeStatus(ctx.actor, input);
    revalidatePath("/appointments");
    return { status: a.status, version: a.version };
  },
);

export const checkInAction = clinicAction("opd.checkin", { permission: "opd.token.create", schema: checkInSchema }, async (input, ctx) => {
  const t = await ctx.services.opd.checkIn(ctx.actor, input);
  revalidatePath("/appointments");
  revalidatePath("/opd");
  return { label: t.label, encounterId: t.encounterId };
});

export const walkInTokenAction = clinicAction("opd.token", { permission: "opd.token.create", schema: walkInTokenSchema }, async (input, ctx) => {
  const t = await ctx.services.opd.createWalkInToken(ctx.actor, input);
  revalidatePath("/opd");
  return { id: t.id, label: t.label, encounterId: t.encounterId };
});

export const moveTokenAction = clinicAction("opd.token.move", { permission: "opd.queue.manage", schema: tokenActionSchema }, async (input, ctx) => {
  const t = await ctx.services.opd.moveToken(ctx.actor, input);
  revalidatePath("/opd");
  return { status: t.status, version: t.version };
});

export const recordVitalsAction = clinicAction("vitals.record", { permission: "vitals.record", schema: vitalsSchema }, async (input, ctx) => {
  const v = await ctx.services.opd.recordVitals(ctx.actor, input);
  revalidatePath("/opd");
  return { id: v.id };
});
