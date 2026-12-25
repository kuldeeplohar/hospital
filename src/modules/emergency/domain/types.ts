import { vitalsHardLimits } from "@/shared/config/limits";

export const TRIAGE_LEVELS = ["RED", "ORANGE", "YELLOW", "GREEN", "BLUE"] as const;
export type TriageLevel = (typeof TRIAGE_LEVELS)[number];
export const ER_OUTCOMES = ["DISCHARGED", "ADMITTED", "REFERRED", "LAMA", "DIED"] as const;
export type ErOutcome = (typeof ER_OUTCOMES)[number];

/** Board order: untriaged first (they must be seen to be triaged), then by severity, then by arrival. */
export function boardRank(level: string | null): number {
  if (!level) return -1;
  const i = TRIAGE_LEVELS.indexOf(level as TriageLevel);
  return i < 0 ? 99 : i;
}

export function sortBoard<T extends { triageLevel: string | null; arrivedAt: Date }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => boardRank(a.triageLevel) - boardRank(b.triageLevel) || a.arrivedAt.getTime() - b.arrivedAt.getTime());
}

export interface MonitoringInput {
  pulse?: number;
  systolic?: number;
  diastolic?: number;
  spo2?: number;
  respRate?: number;
  temperatureC?: number;
  gcs?: number;
  fio2?: number;
  intakeMl?: number;
  outputMl?: number;
}

const extraLimits = { gcs: { min: 3, max: 15 }, fio2: { min: 21, max: 100 }, intakeMl: { min: 0, max: 20_000 }, outputMl: { min: 0, max: 20_000 } } as const;

/** Block: impossible monitoring values. Returns field -> message keys. */
export function monitoringBlockErrors(v: MonitoringInput): Record<string, string[]> {
  const errors: Record<string, string[]> = {};
  const limits: Record<string, { min: number; max: number }> = {
    pulse: vitalsHardLimits.pulse, systolic: vitalsHardLimits.systolic, diastolic: vitalsHardLimits.diastolic, spo2: { min: 0, max: 100 },
    respRate: { min: 0, max: vitalsHardLimits.respRate.max }, temperatureC: vitalsHardLimits.temperatureC, ...extraLimits,
  };
  for (const [k, lim] of Object.entries(limits)) {
    const value = v[k as keyof MonitoringInput];
    if (value === undefined) continue;
    if (value < 0) errors[k] = ["v.vitals.negative"];
    else if (k === "spo2" && value > 100) errors[k] = ["v.vitals.spo2Max"];
    else if (value < lim.min || value > lim.max) errors[k] = ["v.vitals.impossible"];
  }
  if (v.systolic !== undefined && v.diastolic !== undefined && v.diastolic >= v.systolic) errors.diastolic = ["v.vitals.diastolicHigher"];
  if (Object.values(v).every((x) => x === undefined)) errors._form = ["v.vitals.empty"];
  return errors;
}
