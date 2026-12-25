import type { BillingRepository } from "@/modules/billing/repositories/billing.repository";
import type { BillingService } from "@/modules/billing/services/billing.service";
import { dueOf } from "@/modules/billing/domain/types";
import type { Actor } from "@/modules/core/domain/types";
import type { CoreRepositories } from "@/modules/core/repositories/core.repository";
import type { IpdRepository } from "@/modules/ipd/repositories/ipd.repository";
import type { OpdService } from "@/modules/opd/services/opd.service";
import type { PatientRepository } from "@/modules/patients/repositories/patient.repository";
import type { PatientService } from "@/modules/patients/services/patient.service";
import { istDate, type IsoDate } from "@/shared/dates";
import { BlockedError, NotFoundError, ValidationError, type AcknowledgedWarning, type Warning } from "@/shared/errors";
import { formatPaise } from "@/shared/money";
import type { UnitOfWork } from "@/shared/uow";
import { reasonsText, requireAcknowledged } from "@/shared/warnings";
import { insurerExpected, missingDocuments, policyCovers, splitDue, type ClaimDocumentKind } from "../domain/types";
import type { ClaimRow, InsuranceRepository, PolicyRow } from "../repositories/insurance.repository";

type Repos = Pick<CoreRepositories, "audit" | "counters" | "idempotency"> & {
  insurance: InsuranceRepository;
  billing: BillingRepository;
  ipd: Pick<IpdRepository, "admissionsForPatient" | "summary">;
  patients: Pick<PatientRepository, "mergedIds" | "documents">;
};

const year = () => istDate().slice(0, 4);

/**
 * Insurance and TPA. Patient dues and insurer dues are kept apart: an
 * invoice's remaining due is split into the insurer's expected part (open
 * claims) and the patient's part (the rest). Settlement pays the insurer part;
 * any shortfall falls back to the patient automatically because a settled
 * claim expects nothing more.
 */
export class InsuranceService {
  constructor(
    private readonly repos: Repos,
    private readonly uow: UnitOfWork<Repos & Record<string, unknown>>,
    private readonly billing: BillingService,
    private readonly opd: OpdService,
    private readonly patients: PatientService,
  ) {}

  // ---------- masters ----------
  insurers() {
    return this.repos.insurance.insurers();
  }
  async createInsurer(actor: Actor, input: { name: string; kind: string; requiredDocs: ClaimDocumentKind[] }) {
    return this.uow.run(async (r) => {
      const row = await r.insurance.createInsurer(input, actor.id);
      await r.audit.append(actor, { action: "insurance.insurer.create", entity: "Insurer", entityId: row.id, after: { name: input.name } });
      return row;
    });
  }

  async policies(patientId: string) {
    return this.repos.insurance.policiesForPatients(await this.patients.historyIds(patientId));
  }
  async addPolicy(actor: Actor, input: Omit<PolicyRow, "id" | "active">) {
    const errors: Record<string, string[]> = {};
    if (input.validTo < input.validFrom) errors.validTo = ["v.ins.validToBeforeFrom"];
    if (Object.keys(errors).length) throw new ValidationError(errors);
    const insurer = await this.repos.insurance.findInsurer(input.insurerId);
    if (!insurer || !insurer.active) throw new BlockedError("INSURER_INACTIVE", "v.ins.insurerInactive", "insurerId");
    if (input.tpaId && !(await this.repos.insurance.findInsurer(input.tpaId))) throw new NotFoundError("tpa");
    await this.patients.get(input.patientId);
    return this.uow.run(async (r) => {
      const p = await r.insurance.createPolicy(input, actor.id);
      await r.audit.append(actor, { action: "insurance.policy.create", entity: "Patient", entityId: input.patientId, after: { insurer: insurer.name } });
      return p;
    });
  }

  /** The date a policy must cover: the admission date for admitted care, else the encounter's day. */
  private async serviceDate(patientId: string, encounterId: string): Promise<{ date: IsoDate; admissionId: string | null }> {
    const ids = await this.patients.historyIds(patientId);
    const adm = (await this.repos.ipd.admissionsForPatient(ids)).find((a) => a.encounterId === encounterId);
    if (adm) return { date: istDate(adm.admittedAt), admissionId: adm.id };
    const enc = await this.opd.encounter(encounterId);
    if (!enc) throw new NotFoundError("encounter");
    return { date: enc.businessDate as IsoDate, admissionId: null };
  }

  private async policyFor(patientId: string, policyId: string): Promise<PolicyRow> {
    const policy = await this.repos.insurance.findPolicy(policyId);
    const ids = await this.patients.historyIds(patientId);
    if (!policy || !ids.includes(policy.patientId)) throw new NotFoundError("policy");
    return policy;
  }

  // ---------- pre-authorisation ----------
  preAuths(encounterId: string) {
    return this.repos.insurance.preAuthsForEncounter(encounterId);
  }

  async requestPreAuth(actor: Actor, input: { policyId: string; encounterId: string; requested: number; notes?: string }) {
    const enc = await this.opd.encounter(input.encounterId);
    if (!enc) throw new NotFoundError("encounter");
    const policy = await this.policyFor(enc.patientId, input.policyId);
    const { date, admissionId } = await this.serviceDate(enc.patientId, enc.id);
    if (!policyCovers(policy, date)) throw new BlockedError("POLICY_EXPIRED", "v.ins.policyExpired", "policyId", { date });
    return this.uow.run(async (r) => {
      const number = `PA-${year()}-${String(await r.counters.next("preauth", year())).padStart(5, "0")}`;
      const pa = await r.insurance.createPreAuth({ number, policyId: policy.id, patientId: enc.patientId, encounterId: enc.id, admissionId, requestedPaise: input.requested, notes: input.notes ?? null, requestedAt: new Date() }, actor.id);
      await r.audit.append(actor, { action: "insurance.preauth.request", entity: "PreAuth", entityId: pa.id, after: { number, requested: input.requested } });
      return pa;
    });
  }

  async decidePreAuth(actor: Actor, input: { preAuthId: string; version: number; status: "QUERY" | "APPROVED" | "PARTIAL" | "REJECTED" | "CANCELLED"; approved?: number; insurerRef?: string; notes?: string }) {
    const pa = await this.repos.insurance.findPreAuth(input.preAuthId);
    if (!pa) throw new NotFoundError("preAuth");
    if (["REJECTED", "CANCELLED"].includes(pa.status)) throw new BlockedError("PREAUTH_CLOSED", "v.ins.preAuthClosed");
    if ((input.status === "APPROVED" || input.status === "PARTIAL") && input.approved === undefined) throw new ValidationError({ approved: ["v.required"] });
    return this.uow.run(async (r) => {
      const u = await r.insurance.updatePreAuth(pa.id, input.version, {
        status: input.status, approvedPaise: input.status === "APPROVED" || input.status === "PARTIAL" ? (input.approved ?? null) : pa.approvedPaise,
        decidedAt: input.status === "QUERY" ? pa.decidedAt : new Date(), insurerRef: input.insurerRef ?? pa.insurerRef, notes: input.notes ?? pa.notes,
      });
      await r.audit.append(actor, { action: "insurance.preauth.decide", entity: "PreAuth", entityId: pa.id, before: { status: pa.status }, after: { status: input.status, approved: input.approved } });
      return u;
    });
  }

  // ---------- claims ----------
  listClaims(status?: string) {
    return this.repos.insurance.listClaims({ status, limit: 200 });
  }
  async getClaim(id: string): Promise<ClaimRow> {
    const c = await this.repos.insurance.findClaim(id);
    if (!c) throw new NotFoundError("claim");
    return c;
  }
  claimsForInvoices(invoiceIds: string[]) {
    return this.repos.insurance.claimsForInvoices(invoiceIds);
  }
  documents(claimId: string) {
    return this.repos.insurance.documents(claimId);
  }
  queries(claimId: string) {
    return this.repos.insurance.queries(claimId);
  }

  /**
   * Block: invoice not final, policy not valid on the service date, total
   * claims above the final bill. Warn: claim above the approved pre-auth.
   */
  async createClaim(actor: Actor, input: { policyId: string; invoiceId: string; preAuthId?: string; claimed: number; acknowledgedWarnings: AcknowledgedWarning[]; idempotencyKey: string }) {
    const { invoice } = await this.billing.get(input.invoiceId);
    if (invoice.status !== "FINAL") throw new BlockedError("INVOICE_NOT_FINAL", "v.billing.notFinal", "invoiceId");
    const policy = await this.policyFor(invoice.patientId, input.policyId);
    const date = invoice.encounterId ? (await this.serviceDate(invoice.patientId, invoice.encounterId)).date : istDate(invoice.finalizedAt ?? new Date());
    if (!policyCovers(policy, date)) throw new BlockedError("POLICY_EXPIRED", "v.ins.policyExpired", "policyId", { date });
    const warnings: Warning[] = [];
    if (input.preAuthId) {
      const pa = await this.repos.insurance.findPreAuth(input.preAuthId);
      if (!pa || pa.policyId !== policy.id) throw new NotFoundError("preAuth");
      if (pa.approvedPaise !== null && input.claimed > pa.approvedPaise) warnings.push({ code: "CLAIM_ABOVE_APPROVED", message: "w.ins.aboveApproved", params: { approved: formatPaise(pa.approvedPaise) } });
    }
    const acks = requireAcknowledged(warnings, input.acknowledgedWarnings);
    return this.uow.run(async (r) => {
      const claim = await r.idempotency.claim("insurance.claim", input.idempotencyKey, actor.id);
      if (!claim.firstTime) {
        const prev = await r.insurance.findClaim((claim.result as { id: string }).id);
        if (prev) return prev;
      }
      const inv = await r.billing.lockInvoice(invoice.id);
      if (!inv) throw new NotFoundError("invoice");
      const others = (await r.insurance.lockClaimsForInvoice(invoice.id)).filter((c) => c.status !== "REJECTED" && c.status !== "CANCELLED");
      const billable = inv.totalPaise - inv.creditedPaise;
      const alreadyClaimed = others.reduce((a, c) => a + (c.status === "SETTLED" ? c.settledPaise + c.tdsPaise : c.claimedPaise), 0);
      if (alreadyClaimed + input.claimed > billable) throw new BlockedError("CLAIM_ABOVE_BILL", "v.ins.aboveBill", "claimed", { max: formatPaise(Math.max(0, billable - alreadyClaimed)) });
      const number = `CL-${year()}-${String(await r.counters.next("claim", year())).padStart(5, "0")}`;
      const c = await r.insurance.createClaim({ number, policyId: policy.id, patientId: inv.patientId, invoiceId: inv.id, preAuthId: input.preAuthId ?? null, claimedPaise: input.claimed }, actor.id);
      await r.idempotency.complete("insurance.claim", input.idempotencyKey, { id: c.id });
      await r.audit.append(actor, { action: "insurance.claim.create", entity: "Claim", entityId: c.id, after: { number, claimed: input.claimed }, reason: reasonsText(acks) });
      return c;
    });
  }

  async attachDocument(actor: Actor, input: { claimId: string; documentId: string; kind: ClaimDocumentKind }) {
    const c = await this.getClaim(input.claimId);
    const ids = await this.patients.historyIds(c.patientId);
    const docs = await this.repos.patients.documents(ids);
    if (!docs.some((d) => d.id === input.documentId)) throw new NotFoundError("document");
    await this.uow.run(async (r) => {
      await r.insurance.addDocument(input, actor.id);
      await r.audit.append(actor, { action: "insurance.claim.document", entity: "Claim", entityId: c.id, after: { kind: input.kind } });
    });
  }

  /** Documents still missing for submission. */
  async missingFor(claim: ClaimRow): Promise<string[]> {
    const [policy, docs, { invoice }] = await Promise.all([this.repos.insurance.findPolicy(claim.policyId), this.repos.insurance.documents(claim.id), this.billing.get(claim.invoiceId)]);
    const insurer = policy ? await this.repos.insurance.findInsurer(policy.insurerId) : null;
    let dischargeSummary: boolean | null = null;
    if (invoice.encounterId) {
      const ids = await this.patients.historyIds(claim.patientId);
      const adm = (await this.repos.ipd.admissionsForPatient(ids)).find((a) => a.encounterId === invoice.encounterId);
      if (adm) dischargeSummary = (await this.repos.ipd.summary(adm.id))?.status === "SIGNED";
    }
    return missingDocuments(insurer?.requiredDocs ?? [], docs.map((d) => d.kind), { finalBill: invoice.status === "FINAL", dischargeSummary });
  }

  async submit(actor: Actor, input: { claimId: string; version: number }) {
    const c = await this.getClaim(input.claimId);
    if (c.status !== "DRAFT") throw new BlockedError("CLAIM_NOT_DRAFT", "v.ins.notDraft");
    const missing = await this.missingFor(c);
    if (missing.length) throw new BlockedError("CLAIM_DOCUMENTS_MISSING", "v.ins.documentsMissing", "documents", { kinds: missing.join(", ") });
    return this.uow.run(async (r) => {
      const u = await r.insurance.updateClaim(c.id, input.version, { status: "SUBMITTED", submittedAt: new Date() });
      await r.audit.append(actor, { action: "insurance.claim.submit", entity: "Claim", entityId: c.id });
      return u;
    });
  }

  async raiseQuery(actor: Actor, input: { claimId: string; version: number; question: string }) {
    const c = await this.getClaim(input.claimId);
    if (c.status !== "SUBMITTED" && c.status !== "QUERY") throw new BlockedError("CLAIM_NOT_SUBMITTED", "v.ins.notSubmitted");
    return this.uow.run(async (r) => {
      await r.insurance.addQuery({ claimId: c.id, question: input.question, raisedAt: new Date() }, actor.id);
      const u = await r.insurance.updateClaim(c.id, input.version, { status: "QUERY" });
      await r.audit.append(actor, { action: "insurance.claim.query", entity: "Claim", entityId: c.id });
      return u;
    });
  }

  async answerQuery(actor: Actor, input: { claimId: string; queryId: string; response: string }) {
    const c = await this.getClaim(input.claimId);
    return this.uow.run(async (r) => {
      if (!(await r.insurance.answerQuery(input.queryId, input.response, actor.id))) throw new BlockedError("QUERY_ANSWERED", "v.ins.queryAnswered");
      const open = (await r.insurance.queries(c.id)).filter((q) => q.response === null);
      const u = open.length === 0 && c.status === "QUERY" ? await r.insurance.updateClaim(c.id, c.version, { status: "SUBMITTED" }) : c;
      await r.audit.append(actor, { action: "insurance.claim.query.answer", entity: "Claim", entityId: c.id });
      return u;
    });
  }

  async decide(actor: Actor, input: { claimId: string; version: number; status: "APPROVED" | "REJECTED"; approved?: number; insurerRef?: string; reason?: string }) {
    const c = await this.getClaim(input.claimId);
    if (c.status !== "SUBMITTED" && c.status !== "QUERY") throw new BlockedError("CLAIM_NOT_SUBMITTED", "v.ins.notSubmitted");
    if (input.status === "APPROVED") {
      if (input.approved === undefined) throw new ValidationError({ approved: ["v.required"] });
      if (input.approved > c.claimedPaise) throw new ValidationError({ approved: ["v.ins.approvedAboveClaim"] });
    }
    if (input.status === "REJECTED" && (input.reason?.trim().length ?? 0) < 3) throw new ValidationError({ reason: ["v.reason.required"] });
    return this.uow.run(async (r) => {
      const u = await r.insurance.updateClaim(c.id, input.version, {
        status: input.status, approvedPaise: input.status === "APPROVED" ? (input.approved ?? null) : null, insurerRef: input.insurerRef ?? c.insurerRef,
        closeReason: input.status === "REJECTED" ? (input.reason ?? null) : null,
      });
      await r.audit.append(actor, { action: "insurance.claim.decide", entity: "Claim", entityId: c.id, after: { status: input.status, approved: input.approved }, reason: input.reason ?? null });
      return u;
    });
  }

  /**
   * Insurer pays. Block: paying more than approved, or more than the invoice's
   * remaining due. The unpaid rest (shortfall) becomes the patient's due.
   */
  async settle(actor: Actor, input: { claimId: string; version: number; settled: number; tds: number; reference: string; idempotencyKey: string }) {
    const c = await this.getClaim(input.claimId);
    if (c.status !== "APPROVED") throw new BlockedError("CLAIM_NOT_APPROVED", "v.ins.notApproved");
    const credited = input.settled + input.tds;
    if (credited <= 0) throw new ValidationError({ settled: ["v.amountMin"] });
    if (credited > (c.approvedPaise ?? 0)) throw new ValidationError({ settled: ["v.ins.settleAboveApproved"] });
    return this.uow.run(async (r) => {
      const inv = await r.billing.lockInvoice(c.invoiceId);
      if (!inv) throw new NotFoundError("invoice");
      if (credited > dueOf(inv)) throw new BlockedError("SETTLE_ABOVE_DUE", "v.ins.settleAboveDue", "settled", { due: formatPaise(dueOf(inv)) });
      await this.billing.insurerPaymentInTx(r, actor, { invoiceId: inv.id, patientId: inv.patientId, amount: credited, reference: input.reference, idempotencyKey: input.idempotencyKey });
      const u = await r.insurance.updateClaim(c.id, input.version, {
        status: "SETTLED", settledPaise: input.settled, tdsPaise: input.tds, disallowedPaise: Math.max(0, c.claimedPaise - credited), settlementRef: input.reference, settledAt: new Date(),
      });
      await r.audit.append(actor, { action: "insurance.claim.settle", entity: "Claim", entityId: c.id, after: { settled: input.settled, tds: input.tds, shortfall: Math.max(0, c.claimedPaise - credited) } });
      return u;
    });
  }

  async cancelClaim(actor: Actor, input: { claimId: string; version: number; reason: string }) {
    const c = await this.getClaim(input.claimId);
    if (c.status === "SETTLED" || c.status === "CANCELLED" || c.status === "REJECTED") throw new BlockedError("CLAIM_CLOSED", "v.ins.closed");
    return this.uow.run(async (r) => {
      const u = await r.insurance.updateClaim(c.id, input.version, { status: "CANCELLED", closeReason: input.reason });
      await r.audit.append(actor, { action: "insurance.claim.cancel", entity: "Claim", entityId: c.id, reason: input.reason });
      return u;
    });
  }

  // ---------- dues split ----------
  /** Insurer's expected part per invoice (open claims only). Used by billing to keep patient dues separate. */
  async outstandingByInvoice(tx: unknown, invoiceIds: string[]): Promise<Map<string, number>> {
    const repo = tx ? (tx as Repos).insurance : this.repos.insurance;
    const out = new Map<string, number>();
    for (const c of await repo.claimsForInvoices(invoiceIds)) out.set(c.invoiceId, (out.get(c.invoiceId) ?? 0) + insurerExpected(c));
    return out;
  }

  async dueSplit(invoiceId: string) {
    const { invoice } = await this.billing.get(invoiceId);
    const claims = await this.repos.insurance.claimsForInvoices([invoiceId]);
    const expected = claims.reduce((a, c) => a + insurerExpected(c), 0);
    const paidByInsurer = claims.reduce((a, c) => a + (c.status === "SETTLED" ? c.settledPaise + c.tdsPaise : 0), 0);
    const due = dueOf(invoice);
    return { due, ...splitDue(due, expected), paidByInsurer, claims };
  }
}
