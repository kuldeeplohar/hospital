"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { checkUpload } from "@/integrations/storage/file-check";
import { objectKey, SIGNED_URL_TTL_SECONDS, storage } from "@/integrations/storage";
import {
  addAllergySchema, mergePatientsSchema, quickUnknownPatientSchema, registerPatientSchema, removeAllergySchema, searchPatientsSchema, updatePatientSchema,
} from "@/modules/patients/schemas/patient.schemas";
import { clinicAction } from "@/shared/action";
import { NotFoundError, ValidationError } from "@/shared/errors";
import { f } from "@/shared/validation/fields";

export const registerPatientAction = clinicAction("patient.register", { permission: "patient.create", schema: registerPatientSchema }, async (input, ctx) => {
  const p = await ctx.services.patients.register(ctx.actor, input);
  revalidatePath("/patients");
  return { id: p.id, uhid: p.uhid };
});

export const registerUnknownAction = clinicAction("patient.unknown", { permission: "patient.create", schema: quickUnknownPatientSchema }, async (input, ctx) => {
  const p = await ctx.services.patients.registerUnknown(ctx.actor, input);
  return { id: p.id, uhid: p.uhid };
});

export const updatePatientAction = clinicAction("patient.update", { permission: "patient.update", schema: updatePatientSchema }, async (input, ctx) => {
  const p = await ctx.services.patients.update(ctx.actor, input);
  revalidatePath(`/patients/${p.id}`);
  return { version: p.version };
});

export const addAllergyAction = clinicAction("patient.allergy.add", { permission: "patient.update", schema: addAllergySchema }, async (input, ctx) => {
  const a = await ctx.services.patients.addAllergy(ctx.actor, input);
  revalidatePath(`/patients/${input.patientId}`);
  return { id: a.id };
});

export const removeAllergyAction = clinicAction("patient.allergy.remove", { permission: "patient.update", schema: removeAllergySchema }, async (input, ctx) => {
  await ctx.services.patients.removeAllergy(ctx.actor, input);
  revalidatePath(`/patients/${input.patientId}`);
  return { ok: true };
});

const mergeByUhid = z.strictObject({ sourceId: f.uuid(), targetUhid: f.text(20), reason: f.reason() });
export const mergePatientAction = clinicAction("patient.merge", { permission: "patient.merge", schema: mergeByUhid }, async (input, ctx) => {
  const found = await ctx.services.patients.search({ q: input.targetUhid, limit: 1 });
  const target = found.items.find((p) => p.uhid === input.targetUhid.toUpperCase());
  if (!target) throw new ValidationError({ targetUhid: ["errors.notFound"] });
  const parsed = mergePatientsSchema.safeParse({ sourceId: input.sourceId, targetId: target.id, reason: input.reason });
  if (!parsed.success) throw new ValidationError({ targetUhid: ["v.patient.mergeSame"] });
  const r = await ctx.services.patients.merge(ctx.actor, parsed.data);
  revalidatePath(`/patients/${input.sourceId}`);
  return { targetId: target.id, ...r };
});

export const searchPatientsAction = clinicAction("patient.search", { permission: "patient.view", schema: searchPatientsSchema, write: false }, async (input, ctx) => {
  return ctx.services.patients.search({ q: input.q, cursor: input.cursor, limit: input.limit });
});

/** File upload: real type from content, size limit, EXIF removed, random private key. */
export async function uploadPatientFileAction(formData: FormData) {
  const run = clinicAction(
    "patient.document.upload",
    { permission: "patient.documents", schema: z.strictObject({ patientId: f.uuid(), kind: z.enum(["REPORT", "PRESCRIPTION", "ID", "OTHER", "PHOTO"]) }) },
    async (input, ctx) => {
      const file = formData.get("file");
      if (!(file instanceof File)) throw new ValidationError({ file: ["v.file.empty"] });
      const checked = await checkUpload(new Uint8Array(await file.arrayBuffer()));
      if (input.kind === "PHOTO" && checked.mimeType === "application/pdf") throw new ValidationError({ file: ["v.file.type"] });
      const key = objectKey(ctx.tenant.client.id, input.kind === "PHOTO" ? "photos" : "documents", checked.extension);
      await storage(ctx.tenant.db).put(key, checked.bytes, checked.mimeType);
      if (input.kind === "PHOTO") await ctx.services.patients.setPhoto(ctx.actor, input.patientId, key);
      else
        await ctx.services.patients.addDocument(ctx.actor, {
          patientId: input.patientId, kind: input.kind, fileKey: key, fileName: file.name.slice(0, 120).replace(/[^\w.\- ]/g, "_"), mimeType: checked.mimeType, sizeBytes: checked.bytes.byteLength,
        });
      revalidatePath(`/patients/${input.patientId}`);
      return { key };
    },
  );
  return run({ patientId: String(formData.get("patientId") ?? ""), kind: String(formData.get("kind") ?? "") as never });
}

/** Permission is checked before every link; the view is written to the audit log. */
export const documentLinkAction = clinicAction("patient.document.link", { permission: "patient.documents", schema: z.strictObject({ documentId: f.uuid() }), write: false }, async (input, ctx) => {
  const doc = await ctx.services.patients.logDocumentView(ctx.actor, input.documentId);
  if (!doc) throw new NotFoundError("document");
  return { url: await storage(ctx.tenant.db).signedUrl(doc.fileKey, SIGNED_URL_TTL_SECONDS, doc.fileName) };
});
