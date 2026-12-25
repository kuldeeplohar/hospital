export interface AttendanceRow { id: string; staffId: string; date: string; checkIn: Date | null; checkOut: Date | null; version: number }
export interface SalaryRunRow { id: string; staffId: string; month: string; daysInMonth: number; daysPresent: number; grossPaise: number; deductionsPaise: number; netPaise: number; status: string; paidAt: Date | null }
export interface CommissionRow { id: string; doctorId: string; chargeId: string; month: string; basePaise: number; percentBp: number; amountPaise: number; status: string; chargeDescription: string; invoiceNumber: string | null }

export interface HrRepository {
  addShift(data: { branchId: string; staffId: string; date: string; startMinute: number; endMinute: number }, actorId: string): Promise<{ id: string }>;
  shifts(date: string): Promise<{ id: string; staffId: string; startMinute: number; endMinute: number }[]>;
  attendance(staffId: string, date: string): Promise<AttendanceRow | null>;
  attendanceForMonth(month: string): Promise<AttendanceRow[]>;
  upsertAttendance(data: { branchId: string; staffId: string; date: string; checkIn?: Date | null; checkOut?: Date | null }, actorId: string): Promise<AttendanceRow>;
  setSalary(staffId: string, monthlyPaise: number, actorId: string): Promise<void>;
  salaryProfiles(): Promise<{ staffId: string; monthlyPaise: number }[]>;
  salaryRun(staffId: string, month: string): Promise<SalaryRunRow | null>;
  salaryRuns(month: string): Promise<SalaryRunRow[]>;
  createSalaryRun(data: Omit<SalaryRunRow, "id" | "status" | "paidAt"> & { branchId: string; preparedBy: string }): Promise<SalaryRunRow>;
  paySalary(id: string, by: string, mode: string, reference: string | null): Promise<boolean>;
  setCommissionRule(data: { doctorId: string; category: string; percentBp: number }, actorId: string): Promise<void>;
  commissionRules(): Promise<{ id: string; doctorId: string; category: string; percentBp: number }[]>;
  /** Billed charges of a month for doctors' encounters, with the invoice they were billed on. */
  billedChargesForMonth(month: string): Promise<{ chargeId: string; doctorId: string; category: string; amountPaise: number }[]>;
  insertCommission(data: { doctorId: string; chargeId: string; ruleId: string; month: string; basePaise: number; percentBp: number; amountPaise: number }): Promise<boolean>;
  commissions(month: string): Promise<CommissionRow[]>;
  markCommissionsPaid(doctorId: string, month: string): Promise<number>;
}
