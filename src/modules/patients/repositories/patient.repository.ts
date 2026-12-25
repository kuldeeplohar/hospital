import type { Page } from "@/modules/core/domain/types";
import type { Allergy, AllergySeverity, Gender, Patient, PatientListItem, PatientWithAllergies } from "../domain/types";

export interface NewPatient {
  branchId: string;
  uhid: string;
  name: string;
  gender: Gender;
  dob: string | null;
  dobEstimated: boolean;
  phone: string | null;
  phoneMissingReason: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  pincode: string | null;
  bloodGroup: string | null;
  abhaNumber: string | null;
  guardianName: string | null;
  guardianRelation: string | null;
  familyGroupId: string | null;
  familyRelation: string | null;
  isUnknown: boolean;
  notes: string | null;
}

export type PatientPatch = Partial<Omit<NewPatient, "branchId" | "uhid">> & { photoKey?: string | null };

export interface PatientRepository {
  create(data: NewPatient, actorId: string): Promise<Patient>;
  update(id: string, expectedVersion: number, patch: PatientPatch): Promise<Patient>;
  findById(id: string): Promise<PatientWithAllergies | null>;
  findManyByIds(ids: string[]): Promise<PatientListItem[]>;
  search(params: { q?: string; cursor?: string; limit: number }): Promise<Page<PatientListItem>>;
  findByPhone(phone: string): Promise<PatientListItem[]>;
  family(familyGroupId: string): Promise<PatientListItem[]>;
  addAllergy(patientId: string, branchId: string, data: { allergen: string; reaction: string | null; severity: AllergySeverity }, actorId: string): Promise<Allergy>;
  deactivateAllergy(patientId: string, allergyId: string): Promise<void>;
  activeAllergies(patientId: string): Promise<Allergy[]>;
  /** Marks source as merged into target (records are kept, never deleted). */
  markMerged(sourceId: string, targetId: string, sourceVersion: number): Promise<void>;
  recordMerge(data: { branchId: string; sourceId: string; targetId: string; reason: string; snapshot: unknown }, actorId: string): Promise<void>;
  /** The target id plus every patient id merged into it (any depth). */
  mergedIds(targetId: string): Promise<string[]>;
  addDocument(data: { branchId: string; patientId: string; kind: string; fileKey: string; fileName: string; mimeType: string; sizeBytes: number }, actorId: string): Promise<{ id: string }>;
  documents(patientIds: string[]): Promise<{ id: string; kind: string; fileName: string; mimeType: string; sizeBytes: number; fileKey: string; createdAt: Date }[]>;
  createDataRequest(data: { branchId: string; patientId: string; kind: string; details: string | null }, actorId: string): Promise<{ id: string }>;
  listDataRequests(status?: string): Promise<{ id: string; patientId: string; kind: string; status: string; details: string | null; resolution: string | null; createdAt: Date }[]>;
  resolveDataRequest(id: string, status: string, resolution: string): Promise<boolean>;
  findDocument(id: string): Promise<{ id: string; patientId: string; fileKey: string; fileName: string } | null>;
}
