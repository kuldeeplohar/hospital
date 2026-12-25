import { randomUUID } from "node:crypto";
import type { Actor } from "@/modules/core/domain/types";
import type { CoreRepositories } from "@/modules/core/repositories/core.repository";
import { ageOn, dobFromAge, istDate } from "@/shared/dates";
import { BlockedError, NotFoundError, type Warning } from "@/shared/errors";
import type { UnitOfWork } from "@/shared/uow";
import { reasonsText, requireAcknowledged } from "@/shared/warnings";
import { namesLookSimilar, type Patient, type PatientWithAllergies } from "../domain/types";
import type { PatientRepository } from "../repositories/patient.repository";
import type { RegisterPatientInput, UpdatePatientInput } from "../schemas/patient.schemas";

type Repos = Pick<CoreRepositories, "audit" | "counters" | "idempotency"> & { patients: PatientRepository };

export function formatUhid(year: string, seq: number): string {
  return `P${year.slice(2)}-${String(seq).padStart(6, "0")}`;
}

export class PatientService {
  constructor(private readonly repos: Repos, private readonly uow: UnitOfWork<Repos>) {}

  search(params: { q?: string; cursor?: string; limit: number }) {
    return this.repos.patients.search(params);
  }

  async get(id: string): Promise<PatientWithAllergies> {
    const p = await this.repos.patients.findById(id);
    if (!p) throw new NotFoundError("patient");
    return p;
  }

  async family(patient: Patient) {
    return patient.familyGroupId ? (await this.repos.patients.family(patient.familyGroupId)).filter((x) => x.id !== patient.id) : [];
  }

  /** Active allergies, including those recorded on merged duplicate records. */
  activeAllergies(patientId: string) {
    return this.repos.patients.activeAllergies(patientId);
  }

  /** All ids whose history belongs to this patient (merged records included). */
  historyIds(id: string) {
    return this.repos.patients.mergedIds(id);
  }

  private async warningsFor(input: { name: string; phone?: string; dob?: string; ageYears?: number; guardianName?: string }, selfId?: string): Promise<Warning[]> {
    const warnings: Warning[] = [];
    if (input.phone) {
      const samePhone = (await this.repos.patients.findByPhone(input.phone)).filter((p) => p.id !== selfId);
      const similar = samePhone.filter((p) => namesLookSimilar(p.name, input.name));
      if (similar.length) {
        warnings.push({ code: "DUPLICATE_SUSPECT", message: "w.patient.duplicate", params: { uhids: similar.map((s) => s.uhid).join(", ") } });
      }
    }
    const age = input.dob ? ageOn(input.dob) : input.ageYears;
    if (age !== undefined && age < 18 && !input.guardianName) {
      warnings.push({ code: "CHILD_NO_GUARDIAN", message: "w.patient.childNoGuardian" });
    }
    return warnings;
  }

  async register(actor: Actor, input: RegisterPatientInput): Promise<Patient> {
    const acks = requireAcknowledged(await this.warningsFor(input), input.acknowledgedWarnings);
    return this.uow.run(async (r) => {
      const claim = await r.idempotency.claim("patient.register", input.idempotencyKey, actor.id);
      if (!claim.firstTime) {
        const prev = claim.result as { id?: string } | null;
        const existing = prev?.id ? await r.patients.findById(prev.id) : null;
        if (existing) return existing;
        throw new BlockedError("DUPLICATE_SUBMIT", "errors.conflict");
      }
      let familyGroupId: string | null = null;
      if (input.familyOfPatientId) {
        const head = await r.patients.findById(input.familyOfPatientId);
        if (!head) throw new NotFoundError("patient");
        familyGroupId = head.familyGroupId ?? randomUUID();
        if (!head.familyGroupId) await r.patients.update(head.id, head.version, { familyGroupId });
      }
      const year = istDate().slice(0, 4);
      const uhid = formatUhid(year, await r.counters.next("uhid", year));
      const dob = input.dob ?? (input.ageYears !== undefined ? dobFromAge(input.ageYears) : null);
      const patient = await r.patients.create(
        {
          branchId: actor.branchId, uhid, name: input.name, gender: input.gender, dob, dobEstimated: !input.dob && input.ageYears !== undefined,
          phone: input.phone ?? null, phoneMissingReason: input.phone ? null : (input.phoneMissingReason ?? null), email: input.email ?? null,
          address: input.address ?? null, city: input.city ?? null, pincode: input.pincode ?? null, bloodGroup: input.bloodGroup ?? null,
          abhaNumber: input.abhaNumber ?? null, guardianName: input.guardianName ?? null, guardianRelation: input.guardianRelation ?? null,
          familyGroupId, familyRelation: input.familyRelation ?? null, isUnknown: false, notes: input.notes ?? null,
        },
        actor.id,
      );
      for (const a of input.allergies) {
        await r.patients.addAllergy(patient.id, actor.branchId, { allergen: a.allergen, reaction: a.reaction ?? null, severity: a.severity }, actor.id);
      }
      await r.idempotency.complete("patient.register", input.idempotencyKey, { id: patient.id });
      await r.audit.append(actor, { action: "patient.create", entity: "Patient", entityId: patient.id, after: { uhid, allergies: input.allergies.length }, reason: reasonsText(acks) });
      return patient;
    });
  }

  /** Emergency: never let a missing field delay care. */
  async registerUnknown(actor: Actor, input: { gender: Patient["gender"]; approxAgeYears?: number; description?: string; idempotencyKey: string }): Promise<Patient> {
    return this.uow.run(async (r) => {
      const claim = await r.idempotency.claim("patient.unknown", input.idempotencyKey, actor.id);
      if (!claim.firstTime) {
        const prev = claim.result as { id?: string } | null;
        const existing = prev?.id ? await r.patients.findById(prev.id) : null;
        if (existing) return existing;
      }
      const year = istDate().slice(0, 4);
      const seq = await r.counters.next("uhid", year);
      const uhid = formatUhid(year, seq);
      const patient = await r.patients.create(
        {
          branchId: actor.branchId, uhid, name: `Unknown ${uhid}`, gender: input.gender,
          dob: input.approxAgeYears !== undefined ? dobFromAge(input.approxAgeYears) : null, dobEstimated: input.approxAgeYears !== undefined,
          phone: null, phoneMissingReason: "Emergency: not known yet", email: null, address: null, city: null, pincode: null, bloodGroup: null,
          abhaNumber: null, guardianName: null, guardianRelation: null, familyGroupId: null, familyRelation: null, isUnknown: true,
          notes: input.description ?? null,
        },
        actor.id,
      );
      if (claim.firstTime) await r.idempotency.complete("patient.unknown", input.idempotencyKey, { id: patient.id });
      await r.audit.append(actor, { action: "patient.create.unknown", entity: "Patient", entityId: patient.id, after: { uhid } });
      return patient;
    });
  }

  async update(actor: Actor, input: UpdatePatientInput): Promise<Patient> {
    const acks = requireAcknowledged(await this.warningsFor(input, input.patientId), input.acknowledgedWarnings);
    return this.uow.run(async (r) => {
      const before = await r.patients.findById(input.patientId);
      if (!before) throw new NotFoundError("patient");
      if (before.mergedIntoId) throw new BlockedError("PATIENT_MERGED", "v.patient.merged");
      const dob = input.dob ?? (input.ageYears !== undefined ? dobFromAge(input.ageYears) : null);
      const after = await r.patients.update(input.patientId, input.version, {
        name: input.name, gender: input.gender, dob, dobEstimated: !input.dob && input.ageYears !== undefined,
        phone: input.phone ?? null, phoneMissingReason: input.phone ? null : (input.phoneMissingReason ?? null), email: input.email ?? null,
        address: input.address ?? null, city: input.city ?? null, pincode: input.pincode ?? null, bloodGroup: input.bloodGroup ?? null,
        abhaNumber: input.abhaNumber ?? null, guardianName: input.guardianName ?? null, guardianRelation: input.guardianRelation ?? null,
        notes: input.notes ?? null, isUnknown: before.isUnknown && input.name.startsWith("Unknown "),
      });
      const changed = Object.keys(after).filter((k) => JSON.stringify((before as never)[k]) !== JSON.stringify((after as never)[k]) && !["version", "allergies"].includes(k));
      await r.audit.append(actor, {
        action: "patient.update", entity: "Patient", entityId: after.id,
        before: Object.fromEntries(changed.map((k) => [k, (before as never)[k]])),
        after: Object.fromEntries(changed.map((k) => [k, (after as never)[k]])),
        reason: [input.reason, reasonsText(acks)].filter(Boolean).join("; ") || null,
      });
      return after;
    });
  }

  async addAllergy(actor: Actor, input: { patientId: string; allergen: string; reaction?: string; severity: "MILD" | "MODERATE" | "SEVERE" | "UNKNOWN" }) {
    return this.uow.run(async (r) => {
      const p = await r.patients.findById(input.patientId);
      if (!p) throw new NotFoundError("patient");
      const a = await r.patients.addAllergy(p.id, actor.branchId, { allergen: input.allergen, reaction: input.reaction ?? null, severity: input.severity }, actor.id);
      await r.audit.append(actor, { action: "allergy.add", entity: "Patient", entityId: p.id, after: a });
      return a;
    });
  }

  async removeAllergy(actor: Actor, input: { patientId: string; allergyId: string; reason: string }) {
    await this.uow.run(async (r) => {
      await r.patients.deactivateAllergy(input.patientId, input.allergyId);
      await r.audit.append(actor, { action: "allergy.remove", entity: "Patient", entityId: input.patientId, after: { allergyId: input.allergyId }, reason: input.reason });
    });
  }

  /**
   * Safe, audited merge: the duplicate (source) is marked as merged into the
   * target and kept; nothing is deleted or rewritten, so signed records stay
   * untouched and the merge is traceable.
   */
  async merge(actor: Actor, input: { sourceId: string; targetId: string; reason: string }) {
    return this.uow.run(async (r) => {
      const [source, target] = await Promise.all([r.patients.findById(input.sourceId), r.patients.findById(input.targetId)]);
      if (!source || !target) throw new NotFoundError("patient");
      if (source.mergedIntoId) throw new BlockedError("ALREADY_MERGED", "v.patient.merged", "sourceId");
      if (target.mergedIntoId) throw new BlockedError("TARGET_MERGED", "v.patient.merged", "targetId");
      const targetChain = await r.patients.mergedIds(source.id);
      if (targetChain.includes(target.id)) throw new BlockedError("MERGE_CYCLE", "v.patient.mergeCycle", "targetId");
      await r.patients.markMerged(source.id, target.id, source.version);
      await r.patients.recordMerge({ branchId: actor.branchId, sourceId: source.id, targetId: target.id, reason: input.reason, snapshot: source }, actor.id);
      await r.audit.append(actor, { action: "patient.merge", entity: "Patient", entityId: target.id, before: { source: source.uhid }, after: { target: target.uhid }, reason: input.reason });
      return { sourceUhid: source.uhid, targetUhid: target.uhid };
    });
  }

  async addDocument(actor: Actor, data: { patientId: string; kind: string; fileKey: string; fileName: string; mimeType: string; sizeBytes: number }) {
    return this.uow.run(async (r) => {
      const p = await r.patients.findById(data.patientId);
      if (!p) throw new NotFoundError("patient");
      const doc = await r.patients.addDocument({ ...data, branchId: actor.branchId }, actor.id);
      await r.audit.append(actor, { action: "patient.document.add", entity: "Patient", entityId: p.id, after: { documentId: doc.id, kind: data.kind } });
      return doc;
    });
  }

  async setPhoto(actor: Actor, patientId: string, photoKey: string) {
    return this.uow.run(async (r) => {
      const p = await r.patients.findById(patientId);
      if (!p) throw new NotFoundError("patient");
      await r.patients.update(p.id, p.version, { photoKey });
      await r.audit.append(actor, { action: "patient.photo", entity: "Patient", entityId: p.id });
    });
  }

  /**
   * Patient data requests: export, correction and deletion. Deletion requests
   * are recorded and resolved within record-retention rules: signed clinical and
   * financial records are never deleted; contact details may be removed.
   */
  async createDataRequest(actor: Actor, input: { patientId: string; kind: "EXPORT" | "CORRECTION" | "DELETION"; details?: string }) {
    return this.uow.run(async (r) => {
      const p = await r.patients.findById(input.patientId);
      if (!p) throw new NotFoundError("patient");
      const req = await r.patients.createDataRequest({ branchId: actor.branchId, patientId: p.id, kind: input.kind, details: input.details ?? null }, actor.id);
      await r.audit.append(actor, { action: "datarequest.create", entity: "Patient", entityId: p.id, after: { kind: input.kind } });
      return req;
    });
  }

  listDataRequests(status?: string) {
    return this.repos.patients.listDataRequests(status);
  }

  async resolveDataRequest(actor: Actor, input: { requestId: string; status: "DONE" | "REJECTED"; resolution: string }) {
    return this.uow.run(async (r) => {
      const ok = await r.patients.resolveDataRequest(input.requestId, input.status, input.resolution);
      if (!ok) throw new NotFoundError("dataRequest");
      await r.audit.append(actor, { action: "datarequest.resolve", entity: "DataRequest", entityId: input.requestId, after: { status: input.status }, reason: input.resolution });
    });
  }

  /** Records a view of a sensitive file in the audit log. */
  async logDocumentView(actor: Actor, documentId: string) {
    const doc = await this.repos.patients.findDocument(documentId);
    if (!doc) throw new NotFoundError("document");
    await this.repos.audit.append(actor, { action: "patient.document.view", entity: "Patient", entityId: doc.patientId, after: { documentId } });
    return doc;
  }
}
