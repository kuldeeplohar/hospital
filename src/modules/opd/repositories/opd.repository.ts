import type { Encounter, EncounterType, QueueRow, QueueToken, TokenPriority, TokenStatus, VitalsInput } from "../domain/types";

export interface VitalsRecord extends VitalsInput {
  id: string;
  patientId: string;
  encounterId: string | null;
  recordedAt: Date;
  createdBy: string;
  warningNotes: unknown;
}

export interface OpdRepository {
  createEncounter(data: { branchId: string; patientId: string; doctorId: string | null; appointmentId: string | null; type: EncounterType; businessDate: string }, actorId: string): Promise<Encounter>;
  findEncounter(id: string): Promise<Encounter | null>;
  closeEncounter(id: string): Promise<void>;
  encountersForPatient(patientIds: string[], limit: number): Promise<Encounter[]>;
  createToken(data: { branchId: string; doctorId: string; businessDate: string; number: number; label: string; patientId: string; appointmentId: string | null; encounterId: string; priority: TokenPriority; room: string | null }, actorId: string): Promise<QueueToken>;
  findToken(id: string): Promise<QueueToken | null>;
  tokenForEncounter(encounterId: string): Promise<QueueToken | null>;
  moveToken(id: string, expectedVersion: number, from: TokenStatus, to: TokenStatus): Promise<QueueToken>;
  queue(params: { businessDate: string; doctorId?: string; includeDone?: boolean; branchId?: string }): Promise<QueueRow[]>;
  addVitals(data: VitalsInput & { branchId: string; patientId: string; encounterId: string | null; recordedAt: Date; warningNotes: unknown }, actorId: string): Promise<VitalsRecord>;
  vitalsForPatient(patientIds: string[], limit: number): Promise<VitalsRecord[]>;
}
