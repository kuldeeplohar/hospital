import type { IsoDate } from "@/shared/dates";

export const APPOINTMENT_STATUSES = ["HELD", "BOOKED", "CONFIRMED", "CHECKED_IN", "IN_CONSULTATION", "COMPLETED", "CANCELLED", "NO_SHOW", "EXPIRED"] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];
export type AppointmentSource = "WHATSAPP" | "WEBSITE" | "PHONE" | "WALK_IN" | "RECEPTION";

/** Statuses that occupy the doctor's time (the database exclusion constraint uses the same list). */
export const ACTIVE_STATUSES: AppointmentStatus[] = ["HELD", "BOOKED", "CONFIRMED", "CHECKED_IN", "IN_CONSULTATION", "COMPLETED"];

const TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  HELD: ["BOOKED", "EXPIRED", "CANCELLED"],
  BOOKED: ["CONFIRMED", "CHECKED_IN", "CANCELLED", "NO_SHOW"],
  CONFIRMED: ["CHECKED_IN", "CANCELLED", "NO_SHOW"],
  CHECKED_IN: ["IN_CONSULTATION", "CANCELLED"],
  IN_CONSULTATION: ["COMPLETED"],
  COMPLETED: [],
  CANCELLED: [],
  NO_SHOW: [],
  EXPIRED: [],
};

export function canTransition(from: AppointmentStatus, to: AppointmentStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function nextStatuses(from: AppointmentStatus): AppointmentStatus[] {
  return TRANSITIONS[from];
}

export interface Appointment {
  id: string;
  branchId: string;
  patientId: string | null;
  doctorId: string;
  startAt: Date;
  endAt: Date;
  businessDate: IsoDate;
  status: AppointmentStatus;
  source: AppointmentSource;
  holdToken: string | null;
  holdExpiresAt: Date | null;
  reason: string | null;
  cancelReason: string | null;
  rescheduledFromId: string | null;
  encounterId: string | null;
  version: number;
  createdAt: Date;
}

export interface AppointmentListItem extends Appointment {
  patientName: string | null;
  patientUhid: string | null;
  patientPhone: string | null;
  doctorName: string;
}
