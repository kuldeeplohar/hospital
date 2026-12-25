"use server";
import { revalidatePath } from "next/cache";
import {
  ambulanceSchema, bloodUnitSchema, cancelTripSchema, completeTripSchema, dietSchema, discardBloodSchema, dispatchSchema, equipmentSchema, issueBloodSchema, outOfOrderSchema,
  serviceSchema,
} from "@/modules/store/schemas/store.schemas";
import { clinicAction } from "@/shared/action";

const done = () => {
  revalidatePath("/store");
  return { ok: true };
};

export const bloodUnitAction = clinicAction("blood.unit.add", { permission: "bloodbank.manage", schema: bloodUnitSchema }, async (input, ctx) => {
  await ctx.services.store.addBloodUnit(ctx.actor, input);
  return done();
});
export const issueBloodAction = clinicAction("blood.unit.issue", { permission: "bloodbank.manage", schema: issueBloodSchema }, async (input, ctx) => {
  await ctx.services.store.issueBlood(ctx.actor, input);
  return done();
});
export const discardBloodAction = clinicAction("blood.unit.discard", { permission: "bloodbank.manage", schema: discardBloodSchema }, async (input, ctx) => {
  await ctx.services.store.discardBlood(ctx.actor, input);
  return done();
});
export const ambulanceAction = clinicAction("ambulance.add", { permission: "ambulance.manage", schema: ambulanceSchema }, async (input, ctx) => {
  await ctx.services.store.addAmbulance(ctx.actor, input);
  return done();
});
export const dispatchAction = clinicAction("ambulance.dispatch", { permission: "ambulance.manage", schema: dispatchSchema }, async (input, ctx) => {
  await ctx.services.store.dispatch(ctx.actor, input);
  return done();
});
export const completeTripAction = clinicAction("ambulance.complete", { permission: "ambulance.manage", schema: completeTripSchema }, async (input, ctx) => {
  await ctx.services.store.completeTrip(ctx.actor, input);
  return done();
});
export const cancelTripAction = clinicAction("ambulance.cancel", { permission: "ambulance.manage", schema: cancelTripSchema }, async (input, ctx) => {
  await ctx.services.store.cancelTrip(ctx.actor, input);
  return done();
});
export const dietAction = clinicAction("diet.order", { permission: "diet.manage", schema: dietSchema }, async (input, ctx) => {
  await ctx.services.store.setDiet(ctx.actor, input);
  revalidatePath(`/ipd/${input.admissionId}`);
  return done();
});
export const equipmentAction = clinicAction("equipment.add", { permission: "equipment.manage", schema: equipmentSchema }, async (input, ctx) => {
  await ctx.services.store.addEquipment(ctx.actor, input);
  return done();
});
export const serviceAction = clinicAction("equipment.service", { permission: "equipment.manage", schema: serviceSchema }, async (input, ctx) => {
  await ctx.services.store.recordService(ctx.actor, input);
  return done();
});
export const outOfOrderAction = clinicAction("equipment.status", { permission: "equipment.manage", schema: outOfOrderSchema }, async (input, ctx) => {
  await ctx.services.store.setOutOfOrder(ctx.actor, input);
  return done();
});
