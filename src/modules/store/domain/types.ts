import { addDays, type IsoDate } from "@/shared/dates";

export const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;
export type BloodGroup = (typeof BLOOD_GROUPS)[number];
export const BLOOD_COMPONENTS = ["WB", "PRBC", "FFP", "PLT", "CRYO"] as const;
export const DIET_TYPES = ["NORMAL", "SOFT", "LIQUID", "DIABETIC", "RENAL", "LOW_SALT", "HIGH_PROTEIN", "NBM"] as const;
export const AMBULANCE_KINDS = ["BLS", "ALS", "PATIENT_TRANSPORT"] as const;

/** Days before the due date when equipment is flagged. */
export const SERVICE_DUE_WINDOW_DAYS = 7;

export function nextServiceOn(lastServiceOn: IsoDate, intervalDays: number): IsoDate {
  return addDays(lastServiceOn, intervalDays);
}

/** OK, SERVICE_DUE (within the window) or OVERDUE (past the date). OUT_OF_ORDER is set by staff only. */
export function serviceStatus(next: IsoDate, today: IsoDate): "OK" | "SERVICE_DUE" | "OVERDUE" {
  if (next < today) return "OVERDUE";
  if (next <= addDays(today, SERVICE_DUE_WINDOW_DAYS)) return "SERVICE_DUE";
  return "OK";
}
