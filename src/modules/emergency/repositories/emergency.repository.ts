export interface ErCaseRow {
  id: string; branchId: string; number: string; patientId: string; encounterId: string; arrivedAt: Date; complaint: string | null; broughtBy: string | null;
  triageLevel: string | null; triagedAt: Date | null; status: string; outcome: string | null; outcomeNote: string | null; closedAt: Date | null;
  admissionId: string | null; version: number;
}
export interface MlcRow {
  id: string; caseId: string; patientId: string; mlcNumber: string; policeStation: string | null; informedTo: string | null; informedAt: Date | null;
  broughtBy: string | null; incident: string; injuries: string; filedBy: string; filedAt: Date;
  addenda: { id: string; note: string; createdBy: string; createdAt: Date }[];
}
export interface MonitoringRow {
  id: string; recordedAt: Date; pulse: number | null; systolic: number | null; diastolic: number | null; spo2: number | null; respRate: number | null;
  temperatureC: number | null; gcs: number | null; fio2: number | null; ventMode: string | null; intakeMl: number | null; outputMl: number | null; note: string | null; recordedBy: string;
}

export interface EmergencyRepository {
  createCase(data: { branchId: string; number: string; patientId: string; encounterId: string; arrivedAt: Date; complaint: string | null; broughtBy: string | null }, actorId: string): Promise<ErCaseRow>;
  findCase(id: string): Promise<ErCaseRow | null>;
  openCases(branchId?: string): Promise<ErCaseRow[]>;
  casesForPatients(patientIds: string[], limit: number): Promise<ErCaseRow[]>;
  closedSince(since: Date): Promise<ErCaseRow[]>;
  /** Optimistic update; throws StaleVersionError when the version moved. */
  updateCase(id: string, expectedVersion: number, data: Partial<Pick<ErCaseRow, "triageLevel" | "triagedAt" | "status" | "outcome" | "outcomeNote" | "closedAt" | "admissionId">> & { triagedBy?: string }): Promise<ErCaseRow>;
  fileMlc(data: Omit<MlcRow, "id" | "addenda">): Promise<{ id: string }>;
  mlcForCase(caseId: string): Promise<MlcRow | null>;
  addMlcAddendum(mlcId: string, note: string, actorId: string): Promise<void>;
  addMonitoring(data: Omit<MonitoringRow, "id"> & { patientId: string; encounterId: string }): Promise<{ id: string }>;
  monitoring(encounterId: string, limit: number): Promise<MonitoringRow[]>;
}
