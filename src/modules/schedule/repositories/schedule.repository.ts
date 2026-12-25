import type { Break, Doctor, Holiday, Leave, Shift } from "../domain/types";

export type DoctorData = Omit<Doctor, "id" | "version" | "branchId" | "photoKey">;

export interface ScheduleRepository {
  listDoctors(params: { activeOnly?: boolean; websiteOnly?: boolean }): Promise<Doctor[]>;
  findDoctor(id: string): Promise<Doctor | null>;
  findDoctorByStaffId(staffId: string): Promise<Doctor | null>;
  createDoctor(branchId: string, data: DoctorData, actorId: string): Promise<Doctor>;
  updateDoctor(id: string, expectedVersion: number, data: Partial<DoctorData>): Promise<Doctor>;
  shifts(doctorId: string): Promise<Shift[]>;
  shiftsFor(doctorIds: string[]): Promise<Shift[]>;
  findShift(id: string): Promise<Shift | null>;
  addShift(branchId: string, data: { doctorId: string; weekday: number; startMinute: number; endMinute: number; slotMinutes: number; breaks: Break[] }, actorId: string): Promise<Shift>;
  deactivateShift(id: string): Promise<void>;
  leaves(doctorId: string, fromDate: string, toDate: string): Promise<Leave[]>;
  addLeave(branchId: string, data: { doctorId: string; startDate: string; endDate: string; reason: string | null }, actorId: string): Promise<Leave>;
  cancelLeave(id: string): Promise<void>;
  holidays(fromDate: string, toDate: string): Promise<Holiday[]>;
  addHoliday(branchId: string, data: { date: string; name: string }, actorId: string): Promise<Holiday>;
}
