"use server";
import { z } from "zod";
import { clinicAction } from "@/shared/action";
import { f } from "@/shared/validation/fields";

export const startVideoAction = clinicAction("video.start", { permission: "video.consult", schema: z.strictObject({ appointmentId: f.uuid() }) }, async (input, ctx) => {
  const room = await ctx.services.video.start(ctx.actor, input.appointmentId);
  return { doctorUrl: room.doctorUrl };
});
