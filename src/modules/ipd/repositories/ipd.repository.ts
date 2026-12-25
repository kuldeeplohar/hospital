import type { Stay } from "../domain/types";

export interface WardRow { id: string; name: string; type: string; dailyChargePaise: number; beds: BedRow[] }
export interface BedRow { id: string; wardId: string; code: string; status: string; version: number }
export interface BedWithWard extends BedRow { dailyChargePaise: number; branchId: string }
export interface AdmissionRow { id: string; branchId: string; number: string; patientId: string; encounterId: string; admittingDoctorId: string | null; reason: string | null; status: string; admittedAt: Date; dischargedAt: Date | null; version: number; stays: Stay[] }
export interface MedOrderRow { id: string; admissionId: string; medicineName: string; dose: string; route: string; times: string[]; instructions: string | null; status: string; startAt: Date }
export interface SummaryRow { id: string; admissionId: string; diagnosis: string | null; courseInHospital: string | null; procedures: string | null; conditionAtDischarge: string | null; medicationsAdvice: string | null; followUp: string | null; status: string; signedAt: Date | null; version: number }

export interface IpdRepository {
  wards(branchId?: string): Promise<WardRow[]>;
  createWard(data: { branchId: string; name: string; type: string; dailyChargePaise: number }, actorId: string): Promise<{ id: string }>;
  addBed(data: { wardId: string; code: string }, actorId: string): Promise<{ id: string }>;
  findBed(id: string): Promise<BedWithWard | null>;
  /** Optimistic status change: only from the expected status. Returns false if someone else changed it. */
  setBedStatus(id: string, from: string[], to: string): Promise<boolean>;
  createAdmission(data: { branchId: string; number: string; patientId: string; encounterId: string; admittingDoctorId: string | null; reason: string | null; admittedAt: Date }, actorId: string): Promise<{ id: string }>;
  findAdmission(id: string): Promise<AdmissionRow | null>;
  activeAdmissions(branchId?: string): Promise<AdmissionRow[]>;
  admissionsForPatient(patientIds: string[]): Promise<AdmissionRow[]>;
  openStay(data: { admissionId: string; bedId: string; startAt: Date; dailyChargePaise: number }, actorId: string): Promise<{ id: string }>;
  closeStay(admissionId: string, endAt: Date): Promise<{ bedId: string } | null>;
  discharge(id: string, expectedVersion: number, at: Date): Promise<void>;
  addMedOrder(data: Omit<MedOrderRow, "id" | "status">, actorId: string): Promise<{ id: string }>;
  medOrders(admissionId: string): Promise<MedOrderRow[]>;
  findMedOrder(id: string): Promise<MedOrderRow | null>;
  stopMedOrder(id: string, at: Date): Promise<void>;
  stopAllMedOrders(admissionId: string, at: Date): Promise<number>;
  recordDose(data: { orderId: string; admissionId: string; scheduledAt: Date; givenAt: Date; status: string; reason: string | null }, actorId: string): Promise<void>;
  doses(admissionId: string, from: Date, to: Date): Promise<{ orderId: string; scheduledAt: Date; givenAt: Date; status: string; givenBy: string }[]>;
  addNote(data: { admissionId: string; kind: string; note: string }, actorId: string): Promise<void>;
  notes(admissionId: string): Promise<{ kind: string; note: string; createdBy: string; createdAt: Date }[]>;
  summary(admissionId: string): Promise<SummaryRow | null>;
  saveSummary(admissionId: string, data: Omit<SummaryRow, "id" | "admissionId" | "status" | "signedAt" | "version">, actorId: string): Promise<SummaryRow>;
  signSummary(admissionId: string, expectedVersion: number, by: string): Promise<void>;
}
