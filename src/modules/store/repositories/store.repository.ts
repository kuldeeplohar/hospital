import type { IsoDate } from "@/shared/dates";

export interface BloodUnitRow {
  id: string; unitNumber: string; bloodGroup: string; component: string; volumeMl: number | null; source: string | null; collectedOn: IsoDate; expiresOn: IsoDate;
  status: string; patientId: string | null; crossmatch: string | null; issuedAt: Date | null; discardReason: string | null; version: number;
}
export interface AmbulanceRow { id: string; regNumber: string; kind: string; active: boolean }
export interface TripRow {
  id: string; number: string; ambulanceId: string; patientId: string | null; callerName: string | null; callerPhone: string | null; pickup: string; dropAt: string;
  driverName: string | null; status: string; dispatchedAt: Date; completedAt: Date | null; distanceKm: number | null; chargePaise: number; version: number;
}
export interface DietRow { id: string; admissionId: string; dietType: string; notes: string | null; startAt: Date; endAt: Date | null }
export interface EquipmentRow {
  id: string; assetTag: string; name: string; location: string | null; serviceIntervalDays: number; lastServiceOn: IsoDate | null; nextServiceOn: IsoDate; status: string; active: boolean; version: number;
}

export interface StoreRepository {
  bloodStock(): Promise<BloodUnitRow[]>;
  findBloodUnit(id: string): Promise<BloodUnitRow | null>;
  addBloodUnit(data: Omit<BloodUnitRow, "id" | "status" | "patientId" | "crossmatch" | "issuedAt" | "discardReason" | "version">, actorId: string): Promise<BloodUnitRow>;
  updateBloodUnit(id: string, expectedVersion: number, data: Partial<Pick<BloodUnitRow, "status" | "patientId" | "crossmatch" | "issuedAt" | "discardReason">> & { issuedBy?: string }): Promise<BloodUnitRow>;
  issuedToPatients(patientIds: string[]): Promise<BloodUnitRow[]>;

  ambulances(): Promise<AmbulanceRow[]>;
  addAmbulance(data: { regNumber: string; kind: string }, actorId: string): Promise<{ id: string }>;
  findAmbulance(id: string): Promise<AmbulanceRow | null>;
  createTrip(data: Omit<TripRow, "id" | "status" | "completedAt" | "distanceKm" | "chargePaise" | "version">, actorId: string): Promise<TripRow>;
  findTrip(id: string): Promise<TripRow | null>;
  trips(limit: number): Promise<TripRow[]>;
  updateTrip(id: string, expectedVersion: number, data: Partial<Pick<TripRow, "status" | "completedAt" | "distanceKm" | "chargePaise">> & { chargeId?: string | null }): Promise<TripRow>;

  activeDiet(admissionIds: string[]): Promise<DietRow[]>;
  dietHistory(admissionId: string): Promise<DietRow[]>;
  /** Ends the running order (if any) and starts a new one, in the caller's transaction. */
  replaceDiet(data: { admissionId: string; dietType: string; notes: string | null; at: Date }, actorId: string): Promise<DietRow>;
  endDiet(admissionId: string, at: Date): Promise<void>;

  equipment(): Promise<EquipmentRow[]>;
  findEquipment(id: string): Promise<EquipmentRow | null>;
  addEquipment(data: Omit<EquipmentRow, "id" | "status" | "active" | "version">, actorId: string): Promise<EquipmentRow>;
  updateEquipment(id: string, expectedVersion: number | null, data: Partial<Pick<EquipmentRow, "lastServiceOn" | "nextServiceOn" | "status" | "active">>): Promise<EquipmentRow>;
  addServiceLog(data: { equipmentId: string; servicedOn: IsoDate; vendor: string | null; notes: string | null; costPaise: number }, actorId: string): Promise<void>;
  serviceLogs(equipmentId: string): Promise<{ id: string; servicedOn: IsoDate; vendor: string | null; notes: string | null; costPaise: number; createdAt: Date }[]>;
}
