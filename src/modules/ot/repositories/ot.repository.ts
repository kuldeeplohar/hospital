export interface OtRoomRow { id: string; name: string; active: boolean }
export interface SurgeryRow {
  id: string; number: string; patientId: string; encounterId: string; roomId: string; surgeonId: string; anaesthetistId: string | null; procedure: string;
  anaesthesiaType: string | null; emergency: boolean; scheduledStart: Date; scheduledEnd: Date; status: string; chargePaise: number;
  consentAt: Date | null; consentBy: string | null; consentRelation: string | null; consentWitness: string | null; consentTextVersion: string | null;
  checklist: unknown; overrideReason: string | null; startedAt: Date | null; endedAt: Date | null; operativeNote: string | null; noteSignedAt: Date | null;
  cancelReason: string | null; version: number;
  consumables: { id: string; itemName: string; quantity: number; unitPricePaise: number; createdAt: Date }[];
}
export type SurgeryUpdate = Partial<Pick<SurgeryRow, "status" | "consentAt" | "consentBy" | "consentRelation" | "consentWitness" | "consentTextVersion" | "overrideReason" | "startedAt" | "endedAt" | "operativeNote" | "noteSignedAt" | "cancelReason">> & {
  checklist?: object; consentRecordedBy?: string; overrideBy?: string; noteSignedBy?: string;
};

export interface OtRepository {
  rooms(): Promise<OtRoomRow[]>;
  createRoom(data: { branchId: string; name: string }, actorId: string): Promise<{ id: string }>;
  findRoom(id: string): Promise<OtRoomRow | null>;
  /** Throws BlockedError OT_ROOM_BUSY / OT_SURGEON_BUSY / OT_ANAESTHETIST_BUSY from the database exclusion constraints. */
  createSurgery(data: Omit<SurgeryRow, "id" | "status" | "consentAt" | "consentBy" | "consentRelation" | "consentWitness" | "consentTextVersion" | "checklist" | "overrideReason" | "startedAt" | "endedAt" | "operativeNote" | "noteSignedAt" | "cancelReason" | "version" | "consumables"> & { branchId: string }, actorId: string): Promise<SurgeryRow>;
  findSurgery(id: string): Promise<SurgeryRow | null>;
  between(from: Date, to: Date): Promise<SurgeryRow[]>;
  forPatients(patientIds: string[]): Promise<SurgeryRow[]>;
  updateSurgery(id: string, expectedVersion: number, data: SurgeryUpdate): Promise<SurgeryRow>;
  addConsumable(data: { surgeryId: string; itemName: string; quantity: number; unitPricePaise: number; chargeId: string }, actorId: string): Promise<void>;
}
