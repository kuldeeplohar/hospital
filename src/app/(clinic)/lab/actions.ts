"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { checkUpload } from "@/integrations/storage/file-check";
import { objectKey, storage } from "@/integrations/storage";
import { limits } from "@/shared/config/limits";
import { ackCriticalSchema, approveSchema, collectSchema, labTestSchema, orderSchema, radiologyOrderSchema, radiologyReportSchema, rangeSchema, resultSchema } from "@/modules/lab/schemas/lab.schemas";
import { clinicAction } from "@/shared/action";
import { ValidationError } from "@/shared/errors";
import { f } from "@/shared/validation/fields";

export const saveTestAction = clinicAction("lab.test", { permission: "lab.catalogue", schema: labTestSchema }, async (input, ctx) => {
  const t = await ctx.services.lab.saveTest(ctx.actor, input);
  revalidatePath("/lab");
  return { id: t.id };
});
export const addRangeAction = clinicAction("lab.range", { permission: "lab.catalogue", schema: rangeSchema }, async (input, ctx) => {
  const r = await ctx.services.lab.addRange(ctx.actor, input);
  revalidatePath("/lab");
  return { id: r.id };
});
export const approveRangeAction = clinicAction("lab.range.approve", { permission: "lab.approve", schema: z.strictObject({ rangeId: f.uuid(), testId: f.uuid() }) }, async (input, ctx) => {
  await ctx.services.lab.approveRange(ctx.actor, input.rangeId, input.testId);
  revalidatePath("/lab");
  return { ok: true };
});
export const labOrderAction = clinicAction("lab.order", { permission: "lab.order", schema: orderSchema }, async (input, ctx) => {
  const o = await ctx.services.lab.order(ctx.actor, input);
  revalidatePath("/lab");
  return o;
});
export const collectAction = clinicAction("lab.collect", { permission: "lab.sample", schema: collectSchema }, async (input, ctx) => {
  const r = await ctx.services.lab.collect(ctx.actor, input);
  revalidatePath(`/lab/${input.orderId}`);
  return r;
});
export const resultAction = clinicAction("lab.result", { permission: "lab.result", schema: resultSchema }, async (input, ctx) => {
  const r = await ctx.services.lab.enterResult(ctx.actor, input);
  revalidatePath("/lab");
  return r;
});
export const ackCriticalAction = clinicAction("lab.ack", { permission: ["lab.result", "lab.approve"], schema: ackCriticalSchema }, async (input, ctx) => {
  await ctx.services.lab.acknowledgeCritical(ctx.actor, input.orderTestId);
  revalidatePath("/lab");
  return { ok: true };
});
export const approveLabAction = clinicAction("lab.approve", { permission: "lab.approve", schema: approveSchema }, async (input, ctx) => {
  const r = await ctx.services.lab.approve(ctx.actor, input);
  revalidatePath(`/lab/${input.orderId}`);
  return r;
});
export const deliverLabAction = clinicAction("lab.deliver", { permission: "lab.view", schema: z.strictObject({ orderId: f.uuid(), channel: z.enum(["WHATSAPP", "PRINT", "LINK"]) }) }, async (input, ctx) => {
  await ctx.services.lab.deliver(ctx.actor, input);
  revalidatePath(`/lab/${input.orderId}`);
  return { ok: true };
});

export const radiologyOrderAction = clinicAction("radiology.order", { permission: "radiology.order", schema: radiologyOrderSchema }, async (input, ctx) => {
  const o = await ctx.services.radiology.order(ctx.actor, input);
  revalidatePath("/radiology");
  return o;
});
export const radiologyReportAction = clinicAction("radiology.report", { permission: "radiology.report", schema: radiologyReportSchema }, async (input, ctx) => {
  await ctx.services.radiology.report(ctx.actor, input as never);
  revalidatePath("/radiology");
  return { ok: true };
});
export const radiologyApproveAction = clinicAction("radiology.approve", { permission: "radiology.report", schema: approveSchema }, async (input, ctx) => {
  await ctx.services.radiology.approve(ctx.actor, input);
  revalidatePath("/radiology");
  return { ok: true };
});
export const radiologyDeliverAction = clinicAction("radiology.deliver", { permission: "radiology.view", schema: z.strictObject({ orderId: f.uuid(), channel: z.enum(["WHATSAPP", "PRINT", "LINK"]) }) }, async (input, ctx) => {
  await ctx.services.radiology.deliver(ctx.actor, input);
  revalidatePath("/radiology");
  return { ok: true };
});

/** Radiology may upload DICOM with its own size limit. */
export async function radiologyUploadAction(formData: FormData) {
  const run = clinicAction("radiology.upload", { permission: "radiology.upload", schema: z.strictObject({ orderId: f.uuid() }) }, async (input, ctx) => {
    const file = formData.get("file");
    if (!(file instanceof File)) throw new ValidationError({ file: ["v.file.empty"] });
    const checked = await checkUpload(new Uint8Array(await file.arrayBuffer()), { allowed: ["image/jpeg", "image/png", "image/webp", "application/pdf", "application/dicom"], maxBytes: limits.dicom.maxBytes });
    const key = objectKey(ctx.tenant.client.id, "radiology", checked.extension);
    await storage(ctx.tenant.db).put(key, checked.bytes, checked.mimeType);
    await ctx.services.radiology.addFile(ctx.actor, { orderId: input.orderId, fileKey: key, fileName: file.name.slice(0, 120).replace(/[^\w.\- ]/g, "_"), mimeType: checked.mimeType, sizeBytes: checked.bytes.byteLength });
    revalidatePath("/radiology");
    return { ok: true };
  });
  return run({ orderId: String(formData.get("orderId") ?? "") });
}
