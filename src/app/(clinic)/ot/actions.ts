"use server";
import { revalidatePath } from "next/cache";
import { cancelSurgerySchema, checklistSchema, consentSchema, consumableSchema, opNoteSchema, otRoomSchema, startSurgerySchema, surgerySchema, surgeryVersionSchema } from "@/modules/ot/schemas/ot.schemas";
import type { ChecklistPhase } from "@/modules/ot/domain/types";
import { clinicAction } from "@/shared/action";

const done = (id: string) => {
  revalidatePath(`/ot/${id}`);
  return { ok: true };
};

export const otRoomAction = clinicAction("ot.room.create", { permission: "ot.schedule", schema: otRoomSchema }, async (input, ctx) => {
  await ctx.services.ot.createRoom(ctx.actor, input);
  revalidatePath("/ot");
  return { ok: true };
});
export const scheduleSurgeryAction = clinicAction("ot.schedule", { permission: "ot.schedule", schema: surgerySchema }, async (input, ctx) => {
  const s = await ctx.services.ot.scheduleSurgery(ctx.actor, input);
  revalidatePath("/ot");
  return { id: s.id, number: s.number };
});
export const cancelSurgeryAction = clinicAction("ot.cancel", { permission: "ot.schedule", schema: cancelSurgerySchema }, async (input, ctx) => {
  await ctx.services.ot.cancel(ctx.actor, input);
  return done(input.surgeryId);
});
export const consentAction = clinicAction("ot.consent", { permission: "ot.notes", schema: consentSchema }, async (input, ctx) => {
  await ctx.services.ot.recordConsent(ctx.actor, input);
  return done(input.surgeryId);
});
export const checklistAction = clinicAction("ot.checklist", { permission: "ot.notes", schema: checklistSchema }, async (input, ctx) => {
  await ctx.services.ot.updateChecklist(ctx.actor, { ...input, phase: input.phase as ChecklistPhase });
  return done(input.surgeryId);
});
export const startSurgeryAction = clinicAction("ot.start", { permission: "ot.notes", schema: startSurgerySchema }, async (input, ctx) => {
  await ctx.services.ot.start(ctx.actor, input);
  return done(input.surgeryId);
});
export const consumableAction = clinicAction("ot.consumable", { permission: "ot.notes", schema: consumableSchema }, async (input, ctx) => {
  await ctx.services.ot.addConsumable(ctx.actor, input);
  return done(input.surgeryId);
});
export const opNoteAction = clinicAction("ot.note.save", { permission: "ot.notes", schema: opNoteSchema }, async (input, ctx) => {
  await ctx.services.ot.saveNote(ctx.actor, input);
  return done(input.surgeryId);
});
export const signOpNoteAction = clinicAction("ot.note.sign", { permission: "prescription.sign", schema: surgeryVersionSchema }, async (input, ctx) => {
  await ctx.services.ot.signNote(ctx.actor, input);
  return done(input.surgeryId);
});
export const completeSurgeryAction = clinicAction("ot.complete", { permission: "ot.notes", schema: surgeryVersionSchema }, async (input, ctx) => {
  await ctx.services.ot.complete(ctx.actor, input);
  return done(input.surgeryId);
});
