import type { IsoDate } from "@/shared/dates";
import { vitalsHardLimits, type ClinicalRanges } from "@/shared/config/limits";
import type { Warning } from "@/shared/errors";

export type TokenStatus = "WAITING" | "CALLED" | "IN_CONSULTATION" | "DONE" | "SKIPPED" | "CANCELLED";
export type TokenPriority = "NORMAL" | "EMERGENCY";
export type EncounterType = "OPD" | "IPD" | "EMERGENCY";

export interface Encounter {
  id: string;
  branchId: string;
  patientId: string;
  doctorId: string | null;
  appointmentId: string | null;
  type: EncounterType;
  status: "OPEN" | "CLOSED" | "CANCELLED";
  businessDate: IsoDate;
  createdAt: Date;
}

export interface QueueToken {
  id: string;
  branchId: string;
  doctorId: string;
  businessDate: IsoDate;
  number: number;
  label: string;
  patientId: string;
  appointmentId: string | null;
  encounterId: string;
  status: TokenStatus;
  priority: TokenPriority;
  room: string | null;
  calledAt: Date | null;
  version: number;
  createdAt: Date;
}

export interface QueueRow extends QueueToken {
  patientName: string;
  patientUhid: string;
  doctorName: string;
  hasVitals: boolean;
}

const TOKEN_TRANSITIONS: Record<TokenStatus, TokenStatus[]> = {
  WAITING: ["CALLED", "IN_CONSULTATION", "SKIPPED", "CANCELLED"],
  CALLED: ["IN_CONSULTATION", "SKIPPED", "WAITING", "CANCELLED"],
  IN_CONSULTATION: ["DONE"],
  SKIPPED: ["WAITING", "CANCELLED"],
  DONE: [],
  CANCELLED: [],
};

export function canMoveToken(from: TokenStatus, to: TokenStatus): boolean {
  return TOKEN_TRANSITIONS[from].includes(to);
}

/** Queue order: emergency first, then by token number. */
export function sortQueue<T extends Pick<QueueToken, "priority" | "number" | "status">>(rows: T[]): T[] {
  const rank: Record<TokenStatus, number> = { IN_CONSULTATION: 0, CALLED: 1, WAITING: 2, SKIPPED: 3, DONE: 4, CANCELLED: 5 };
  return [...rows].sort((a, b) => rank[a.status] - rank[b.status] || (a.priority === b.priority ? 0 : a.priority === "EMERGENCY" ? -1 : 1) || a.number - b.number);
}

export function tokenLabel(number: number, priority: TokenPriority, prefix?: string): string {
  return `${priority === "EMERGENCY" ? "E" : (prefix ?? "")}${priority === "EMERGENCY" || prefix ? "-" : ""}${number}`;
}

export interface VitalsInput {
  heightCm?: number;
  weightKg?: number;
  temperatureC?: number;
  pulse?: number;
  respRate?: number;
  systolic?: number;
  diastolic?: number;
  spo2?: number;
  bloodSugar?: number;
  painScore?: number;
}

/** Block: impossible values. Returns field -> message key. */
export function vitalsBlockErrors(v: VitalsInput): Record<string, string[]> {
  const errors: Record<string, string[]> = {};
  for (const [k, lim] of Object.entries(vitalsHardLimits) as [keyof VitalsInput, { min: number; max: number }][]) {
    const value = v[k];
    if (value === undefined) continue;
    if (value < 0) errors[k] = ["v.vitals.negative"];
    else if (value < lim.min || value > lim.max) errors[k] = [k === "spo2" && value > 100 ? "v.vitals.spo2Max" : "v.vitals.impossible"];
  }
  if (v.systolic !== undefined && v.diastolic !== undefined && v.diastolic >= v.systolic) errors.diastolic = ["v.vitals.diastolicHigher"];
  if (Object.values(v).every((x) => x === undefined)) errors._form = ["v.vitals.empty"];
  return errors;
}

/** Warn: outside the ranges approved by the clinic's doctor. */
export function vitalsWarnings(v: VitalsInput, ranges: ClinicalRanges): Warning[] {
  const out: Warning[] = [];
  for (const [k, r] of Object.entries(ranges) as [keyof ClinicalRanges, { min: number; max: number }][]) {
    const value = v[k as keyof VitalsInput];
    if (value === undefined) continue;
    if (value < r.min || value > r.max) out.push({ code: `VITAL_${k.toUpperCase()}`, message: "w.vitals.outOfRange", params: { field: k, value, min: r.min, max: r.max } });
  }
  return out;
}
