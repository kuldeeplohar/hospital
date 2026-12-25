export type ValueType = "NUMBER" | "TEXT" | "OPTION";
export type Flag = "NORMAL" | "LOW" | "HIGH" | "CRITICAL_LOW" | "CRITICAL_HIGH" | "ABNORMAL";
export type LabOrderStatus = "ORDERED" | "SAMPLE_COLLECTED" | "RESULTED" | "APPROVED" | "CANCELLED";

export interface LabTest { id: string; code: string; name: string; sampleType: string; valueType: ValueType; unit: string | null; options: string[]; pricePaise: number; active: boolean; version: number }

export interface Range {
  id: string; testId: string; gender: string | null; minAgeYears: number; maxAgeYears: number;
  low: number | null; high: number | null; criticalLow: number | null; criticalHigh: number | null; approvedBy: string | null; active: boolean;
}

export interface OrderTestView {
  id: string; testId: string; testName: string; unit: string | null; valueType: ValueType; options: string[]; sampleId: string | null;
  result: { valueNumber: number | null; valueText: string | null; flag: Flag; criticalAckAt: Date | null; enteredAt: Date } | null;
  /** All ranges of the test; `range` is the approved one that fits this patient. */
  ranges: Range[];
  range: Range | null;
}

export interface LabOrderView {
  id: string; number: string; patientId: string; encounterId: string; status: LabOrderStatus; approvedBy: string | null; approvedAt: Date | null;
  createdAt: Date; version: number; tests: OrderTestView[]; samples: { id: string; barcode: string; sampleType: string; collectedAt: Date }[];
}

/** The approved range that fits the patient (gender + age), most specific first. */
export function pickRange(ranges: Range[], gender: string, ageYears: number | null): Range | null {
  const usable = ranges.filter((r) => r.active && r.approvedBy && (ageYears === null || (ageYears >= r.minAgeYears && ageYears <= r.maxAgeYears)));
  return usable.find((r) => r.gender === gender) ?? usable.find((r) => !r.gender) ?? null;
}

export function flagFor(value: number, range: Range | null): Flag {
  if (!range) return "NORMAL";
  if (range.criticalLow !== null && value <= range.criticalLow) return "CRITICAL_LOW";
  if (range.criticalHigh !== null && value >= range.criticalHigh) return "CRITICAL_HIGH";
  if (range.low !== null && value < range.low) return "LOW";
  if (range.high !== null && value > range.high) return "HIGH";
  return "NORMAL";
}

export const isCritical = (f: Flag) => f === "CRITICAL_LOW" || f === "CRITICAL_HIGH";

/** A large change from the last result (more than 50 %) is worth a second look. */
export function bigChange(previous: number | null, value: number): boolean {
  if (previous === null || previous === 0) return false;
  return Math.abs(value - previous) / Math.abs(previous) > 0.5;
}
