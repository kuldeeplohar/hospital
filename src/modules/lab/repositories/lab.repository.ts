import type { LabOrderView, LabTest, Range } from "../domain/types";

export interface RadiologyView {
  id: string; number: string; patientId: string; encounterId: string; modality: string; studyName: string; status: string; reportText: string | null;
  approvedBy: string | null; approvedAt: Date | null; version: number; createdAt: Date; files: { id: string; fileKey: string; fileName: string; mimeType: string; sizeBytes: number }[];
}

export interface LabRepository {
  tests(activeOnly?: boolean): Promise<LabTest[]>;
  findTest(id: string): Promise<LabTest | null>;
  saveTest(data: Omit<LabTest, "id" | "version"> & { id?: string; version?: number }, actorId: string): Promise<LabTest>;
  ranges(testId: string): Promise<Range[]>;
  addRange(data: Omit<Range, "id" | "approvedBy" | "active">, actorId: string): Promise<Range>;
  approveRange(id: string, approvedBy: string): Promise<void>;
  createOrder(data: { branchId: string; number: string; patientId: string; encounterId: string; prescriptionId: string | null; testIds: string[] }, actorId: string): Promise<{ id: string; orderTests: { id: string; testId: string }[] }>;
  findOrder(id: string): Promise<LabOrderView | null>;
  orderIdForTest(orderTestId: string): Promise<string | null>;
  listOrders(params: { status?: string; patientIds?: string[]; limit: number }): Promise<(Omit<LabOrderView, "tests" | "samples"> & { testCount: number })[]>;
  setStatus(id: string, expectedVersion: number | null, status: string, approval?: { by: string; at: Date }): Promise<void>;
  createSample(data: { orderId: string; barcode: string; sampleType: string; collectedBy: string }): Promise<{ id: string }>;
  attachSample(orderTestIds: string[], sampleId: string): Promise<void>;
  upsertResult(orderTestId: string, data: { valueNumber: number | null; valueText: string | null; flag: string; warningReason: string | null; enteredBy: string }): Promise<void>;
  ackCritical(orderTestId: string, by: string): Promise<void>;
  previousNumeric(patientIds: string[], testId: string, excludeOrderId: string): Promise<number | null>;
  recordDelivery(kind: "LAB" | "RADIOLOGY", orderId: string, channel: string, actorId: string): Promise<void>;

  createRadiology(data: { branchId: string; number: string; patientId: string; encounterId: string; modality: string; studyName: string; pricePaise: number }, actorId: string): Promise<{ id: string }>;
  findRadiology(id: string): Promise<RadiologyView | null>;
  listRadiology(limit: number): Promise<RadiologyView[]>;
  addRadiologyFile(data: { orderId: string; fileKey: string; fileName: string; mimeType: string; sizeBytes: number }, actorId: string): Promise<void>;
  updateRadiology(id: string, expectedVersion: number, patch: { status?: string; reportText?: string; reportedBy?: string; approvedBy?: string; approvedAt?: Date }): Promise<void>;
}
