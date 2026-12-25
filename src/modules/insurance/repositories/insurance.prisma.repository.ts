import type { Prisma } from "@/generated/tenant/client";
import { dateToDb, dbToDate } from "@/shared/dates";
import type { TenantDbOrTx } from "@/shared/db/tenant";
import { BlockedError, StaleVersionError, isUniqueViolation } from "@/shared/errors";
import type { ClaimRow, InsuranceRepository, PolicyRow, PreAuthRow } from "./insurance.repository";

const toPolicy = (r: Prisma.InsurancePolicyGetPayload<object>): PolicyRow => ({
  id: r.id, patientId: r.patientId, insurerId: r.insurerId, tpaId: r.tpaId, policyNumber: r.policyNumber, memberId: r.memberId, holderName: r.holderName,
  validFrom: dbToDate(r.validFrom), validTo: dbToDate(r.validTo), sumInsuredPaise: r.sumInsuredPaise, active: r.active,
});
const toPreAuth = (r: Prisma.PreAuthGetPayload<object>): PreAuthRow => ({
  id: r.id, number: r.number, policyId: r.policyId, patientId: r.patientId, encounterId: r.encounterId, admissionId: r.admissionId, requestedPaise: r.requestedPaise,
  approvedPaise: r.approvedPaise, status: r.status, insurerRef: r.insurerRef, notes: r.notes, requestedAt: r.requestedAt, decidedAt: r.decidedAt, version: r.version,
});
const toClaim = (r: Prisma.ClaimGetPayload<object>): ClaimRow => ({
  id: r.id, number: r.number, policyId: r.policyId, patientId: r.patientId, invoiceId: r.invoiceId, preAuthId: r.preAuthId, claimedPaise: r.claimedPaise,
  approvedPaise: r.approvedPaise, settledPaise: r.settledPaise, tdsPaise: r.tdsPaise, disallowedPaise: r.disallowedPaise, status: r.status, insurerRef: r.insurerRef,
  settlementRef: r.settlementRef, submittedAt: r.submittedAt, settledAt: r.settledAt, closeReason: r.closeReason, version: r.version,
});

export class PrismaInsuranceRepository implements InsuranceRepository {
  constructor(private readonly db: TenantDbOrTx) {}

  async insurers() {
    return this.db.insurer.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, kind: true, requiredDocs: true, active: true } });
  }
  async findInsurer(id: string) {
    return this.db.insurer.findUnique({ where: { id }, select: { id: true, name: true, kind: true, requiredDocs: true, active: true } });
  }
  async createInsurer(data: { name: string; kind: string; requiredDocs: string[] }, actorId: string) {
    try {
      return await this.db.insurer.create({ data: { ...data, createdBy: actorId }, select: { id: true } });
    } catch (e) {
      if (isUniqueViolation(e)) throw new BlockedError("INSURER_EXISTS", "v.ins.insurerExists", "name");
      throw e;
    }
  }
  async policiesForPatients(patientIds: string[]) {
    return (await this.db.insurancePolicy.findMany({ where: { patientId: { in: patientIds } }, orderBy: { validTo: "desc" } })).map(toPolicy);
  }
  async findPolicy(id: string) {
    const r = await this.db.insurancePolicy.findUnique({ where: { id } });
    return r ? toPolicy(r) : null;
  }
  async createPolicy(data: Omit<PolicyRow, "id" | "active">, actorId: string) {
    try {
      return toPolicy(await this.db.insurancePolicy.create({ data: { ...data, validFrom: dateToDb(data.validFrom), validTo: dateToDb(data.validTo), createdBy: actorId } }));
    } catch (e) {
      if (isUniqueViolation(e)) throw new BlockedError("POLICY_EXISTS", "v.ins.policyExists", "policyNumber");
      throw e;
    }
  }
  async createPreAuth(data: Parameters<InsuranceRepository["createPreAuth"]>[0], actorId: string) {
    return toPreAuth(await this.db.preAuth.create({ data: { ...data, createdBy: actorId } }));
  }
  async findPreAuth(id: string) {
    const r = await this.db.preAuth.findUnique({ where: { id } });
    return r ? toPreAuth(r) : null;
  }
  async preAuthsForEncounter(encounterId: string) {
    return (await this.db.preAuth.findMany({ where: { encounterId }, orderBy: { requestedAt: "desc" } })).map(toPreAuth);
  }
  async updatePreAuth(id: string, expectedVersion: number, data: Parameters<InsuranceRepository["updatePreAuth"]>[2]) {
    const r = await this.db.preAuth.updateMany({ where: { id, version: expectedVersion }, data: { ...data, version: { increment: 1 } } });
    if (r.count === 0) throw new StaleVersionError();
    return toPreAuth((await this.db.preAuth.findUnique({ where: { id } }))!);
  }
  async createClaim(data: Parameters<InsuranceRepository["createClaim"]>[0], actorId: string) {
    return toClaim(await this.db.claim.create({ data: { ...data, createdBy: actorId } }));
  }
  async findClaim(id: string) {
    const r = await this.db.claim.findUnique({ where: { id } });
    return r ? toClaim(r) : null;
  }
  async lockClaimsForInvoice(invoiceId: string) {
    const ids = await this.db.$queryRaw<{ id: string }[]>`SELECT id FROM "Claim" WHERE "invoiceId" = ${invoiceId}::uuid FOR UPDATE`;
    if (!ids.length) return [];
    return (await this.db.claim.findMany({ where: { id: { in: ids.map((x) => x.id) } } })).map(toClaim);
  }
  async claimsForInvoices(invoiceIds: string[]) {
    if (!invoiceIds.length) return [];
    return (await this.db.claim.findMany({ where: { invoiceId: { in: invoiceIds } }, orderBy: { createdAt: "asc" } })).map(toClaim);
  }
  async listClaims(params: { status?: string; limit: number }) {
    return (await this.db.claim.findMany({ where: params.status ? { status: params.status } : {}, orderBy: { createdAt: "desc" }, take: params.limit })).map(toClaim);
  }
  async updateClaim(id: string, expectedVersion: number, data: Parameters<InsuranceRepository["updateClaim"]>[2]) {
    const r = await this.db.claim.updateMany({ where: { id, version: expectedVersion }, data: { ...data, version: { increment: 1 } } });
    if (r.count === 0) throw new StaleVersionError();
    return toClaim((await this.db.claim.findUnique({ where: { id } }))!);
  }
  async addDocument(data: { claimId: string; kind: string; documentId: string }, actorId: string) {
    try {
      await this.db.claimDocument.create({ data: { ...data, createdBy: actorId } });
    } catch (e) {
      if (isUniqueViolation(e)) throw new BlockedError("DOCUMENT_ATTACHED", "v.ins.documentAttached", "documentId");
      throw e;
    }
  }
  async documents(claimId: string) {
    return this.db.claimDocument.findMany({ where: { claimId }, orderBy: { createdAt: "asc" }, select: { id: true, kind: true, documentId: true, createdAt: true } });
  }
  async addQuery(data: { claimId: string; question: string; raisedAt: Date }, actorId: string) {
    return this.db.claimQuery.create({ data: { ...data, createdBy: actorId }, select: { id: true } });
  }
  async answerQuery(id: string, response: string, actorId: string) {
    const r = await this.db.claimQuery.updateMany({ where: { id, response: null }, data: { response, respondedAt: new Date(), respondedBy: actorId } });
    return r.count === 1;
  }
  async queries(claimId: string) {
    return this.db.claimQuery.findMany({ where: { claimId }, orderBy: { raisedAt: "asc" }, select: { id: true, question: true, raisedAt: true, response: true, respondedAt: true } });
  }
}
