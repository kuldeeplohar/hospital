import { z } from "zod";
import { f } from "@/shared/validation/fields";
import { DOCUMENT_KINDS } from "../domain/types";

const version = () => z.number().int().min(0);
export const insurerSchema = z.strictObject({ name: f.text(120), kind: z.enum(["INSURER", "TPA", "GOVT_SCHEME", "CORPORATE"]), requiredDocs: z.array(z.enum(DOCUMENT_KINDS)).max(DOCUMENT_KINDS.length).default([]) });
export const policySchema = z.strictObject({
  patientId: f.uuid(), insurerId: f.uuid(), tpaId: f.optionalUuid(), policyNumber: f.text(60), memberId: f.optionalText(60), holderName: f.name(),
  validFrom: f.isoDate(), validTo: f.isoDate(), sumInsured: f.rupees().optional(),
}).refine((v) => v.validTo >= v.validFrom, { path: ["validTo"], message: "v.ins.validToBeforeFrom" });
export const preAuthSchema = z.strictObject({ policyId: f.uuid(), encounterId: f.uuid(), requested: f.rupees({ min: 1 }), notes: f.optionalText(500) });
export const preAuthDecisionSchema = z.strictObject({
  preAuthId: f.uuid(), version: version(), status: z.enum(["QUERY", "APPROVED", "PARTIAL", "REJECTED", "CANCELLED"]), approved: f.rupees().optional(), insurerRef: f.optionalText(60), notes: f.optionalText(500),
});
export const claimSchema = z.strictObject({ policyId: f.uuid(), invoiceId: f.uuid(), preAuthId: f.optionalUuid(), claimed: f.rupees({ min: 1 }), acknowledgedWarnings: f.acknowledgedWarnings(), idempotencyKey: f.idempotencyKey() });
export const claimDocumentSchema = z.strictObject({ claimId: f.uuid(), documentId: f.uuid(), kind: z.enum(DOCUMENT_KINDS) });
export const claimVersionSchema = z.strictObject({ claimId: f.uuid(), version: version() });
export const claimQuerySchema = z.strictObject({ claimId: f.uuid(), version: version(), question: f.text(1000) });
export const claimAnswerSchema = z.strictObject({ claimId: f.uuid(), queryId: f.uuid(), response: f.text(2000) });
export const claimDecisionSchema = z.strictObject({ claimId: f.uuid(), version: version(), status: z.enum(["APPROVED", "REJECTED"]), approved: f.rupees().optional(), insurerRef: f.optionalText(60), reason: f.optionalText(500) });
export const settleSchema = z.strictObject({ claimId: f.uuid(), version: version(), settled: f.rupees(), tds: f.rupees().default(0), reference: f.text(80), idempotencyKey: f.idempotencyKey() });
export const cancelClaimSchema = z.strictObject({ claimId: f.uuid(), version: version(), reason: f.reason() });
