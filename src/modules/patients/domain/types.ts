import type { IsoDate } from "@/shared/dates";

export type Gender = "MALE" | "FEMALE" | "OTHER" | "NOT_STATED";
export type AllergySeverity = "MILD" | "MODERATE" | "SEVERE" | "UNKNOWN";

export interface Allergy {
  id: string;
  allergen: string;
  reaction: string | null;
  severity: AllergySeverity;
  active: boolean;
}

export interface Patient {
  id: string;
  branchId: string;
  uhid: string;
  name: string;
  gender: Gender;
  dob: IsoDate | null;
  dobEstimated: boolean;
  phone: string | null;
  phoneMissingReason: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  pincode: string | null;
  bloodGroup: string | null;
  abhaNumber: string | null;
  guardianName: string | null;
  guardianRelation: string | null;
  familyGroupId: string | null;
  familyRelation: string | null;
  photoKey: string | null;
  isUnknown: boolean;
  notes: string | null;
  mergedIntoId: string | null;
  active: boolean;
  version: number;
  createdAt: Date;
}

export interface PatientWithAllergies extends Patient {
  allergies: Allergy[];
}

export interface PatientListItem {
  id: string;
  uhid: string;
  name: string;
  gender: Gender;
  dob: IsoDate | null;
  dobEstimated: boolean;
  phone: string | null;
  isUnknown: boolean;
  mergedIntoId: string | null;
}

export const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;

/** Simple similarity for duplicate warnings: same first token or one name contains the other. */
export function namesLookSimilar(a: string, b: string): boolean {
  const x = a.toLowerCase().replace(/[^\p{L}\p{M}\s]/gu, "").trim();
  const y = b.toLowerCase().replace(/[^\p{L}\p{M}\s]/gu, "").trim();
  if (!x || !y) return false;
  if (x === y || x.includes(y) || y.includes(x)) return true;
  const fx = x.split(/\s+/)[0]!;
  const fy = y.split(/\s+/)[0]!;
  return fx.length >= 3 && fx === fy;
}

/** Masks a phone for lists and TV-like places: +91 98xxxxx210 */
export function maskPhone(phone: string | null): string {
  if (!phone) return "—";
  return `${phone.slice(0, 5)}xxxxx${phone.slice(-3)}`;
}
