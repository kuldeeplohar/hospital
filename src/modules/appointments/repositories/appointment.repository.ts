import type { Appointment, AppointmentListItem, AppointmentSource, AppointmentStatus } from "../domain/types";

export interface NewAppointment {
  branchId: string;
  patientId: string | null;
  doctorId: string;
  startAt: Date;
  endAt: Date;
  businessDate: string;
  status: AppointmentStatus;
  source: AppointmentSource;
  holdToken: string | null;
  holdExpiresAt: Date | null;
  reason: string | null;
  rescheduledFromId: string | null;
}

export interface AppointmentRepository {
  /** Inserts; throws SLOT_TAKEN when the database exclusion constraint rejects it. */
  create(data: NewAppointment, actorId: string): Promise<Appointment>;
  findById(id: string): Promise<Appointment | null>;
  findByHoldToken(token: string): Promise<Appointment | null>;
  /** Optimistic transition: only if the row still has `from` status and version. */
  transition(id: string, expectedVersion: number, from: AppointmentStatus, to: AppointmentStatus, patch?: { patientId?: string; cancelReason?: string | null; encounterId?: string; holdToken?: null; holdExpiresAt?: null }): Promise<Appointment>;
  logEvent(appointmentId: string, fromStatus: AppointmentStatus | null, toStatus: AppointmentStatus, actorId: string, reason: string | null): Promise<void>;
  /** Flips expired holds to EXPIRED (optionally only for one doctor/time range). Returns count. */
  expireHolds(now: Date, scope?: { doctorId: string; startAt: Date; endAt: Date }): Promise<number>;
  activeForDoctor(doctorId: string, from: Date, to: Date): Promise<{ id: string; startAt: Date; endAt: Date; status: AppointmentStatus; patientId: string | null; holdExpiresAt: Date | null }[]>;
  activeForPatientOnDay(patientId: string, doctorId: string, businessDate: string): Promise<Appointment[]>;
  listDay(params: { businessDate: string; doctorId?: string; status?: AppointmentStatus; branchId?: string }): Promise<AppointmentListItem[]>;
  listForPatient(patientIds: string[], limit: number): Promise<AppointmentListItem[]>;
  overdueForNoShow(cutoff: Date): Promise<Appointment[]>;
  upcomingBetween(from: Date, to: Date, statuses: AppointmentStatus[]): Promise<AppointmentListItem[]>;
}
