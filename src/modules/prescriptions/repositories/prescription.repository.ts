import type { Certificate, LabOrderItem, MedicineTemplate, Prescription, PrescriptionItem } from "../domain/types";

export interface RxContent {
  complaints: string | null;
  findings: string | null;
  diagnosis: string | null;
  advice: string | null;
  clinicalNotes: string | null;
  followUpDate: string | null;
}

export interface PrescriptionRepository {
  createDraft(data: { branchId: string; encounterId: string; patientId: string; doctorId: string; versionNo: number; previousVersionId: string | null; amendmentReason: string | null } & Partial<RxContent>, actorId: string): Promise<Prescription>;
  findById(id: string): Promise<Prescription | null>;
  latestForEncounter(encounterId: string): Promise<Prescription | null>;
  updateDraft(id: string, expectedVersion: number, content: RxContent): Promise<void>;
  replaceItems(id: string, items: PrescriptionItem[], labOrders: LabOrderItem[]): Promise<void>;
  sign(id: string, expectedVersion: number, signedBy: string, at: Date): Promise<void>;
  markSuperseded(id: string, at: Date): Promise<void>;
  listForPatient(patientIds: string[], limit: number): Promise<Prescription[]>;
  signedWithFollowUpOn(date: string): Promise<Prescription[]>;
  templates(doctorId: string | null): Promise<MedicineTemplate[]>;
  saveTemplate(data: { id?: string; branchId: string; doctorId: string | null; name: string; items: MedicineTemplate["items"] }, actorId: string): Promise<MedicineTemplate>;
  deleteTemplate(id: string): Promise<void>;
  createCertificate(data: Omit<Certificate, "id"> & { branchId: string; encounterId: string | null }, actorId: string): Promise<Certificate>;
  findCertificate(id: string): Promise<Certificate | null>;
  certificatesForPatient(patientIds: string[]): Promise<Certificate[]>;
}
