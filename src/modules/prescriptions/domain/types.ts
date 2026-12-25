import type { IsoDate } from "@/shared/dates";
import type { Warning } from "@/shared/errors";
import { limits } from "@/shared/config/limits";

export interface PrescriptionItem {
  id?: string;
  medicineName: string;
  dose: string;
  frequency: string;
  durationDays: number;
  route: string | null;
  instructions: string | null;
  allergyOverrideReason: string | null;
}

export interface LabOrderItem {
  testName: string;
  notes: string | null;
}

export interface Prescription {
  id: string;
  branchId: string;
  encounterId: string;
  patientId: string;
  doctorId: string;
  status: "DRAFT" | "SIGNED";
  versionNo: number;
  previousVersionId: string | null;
  supersededAt: Date | null;
  amendmentReason: string | null;
  complaints: string | null;
  findings: string | null;
  diagnosis: string | null;
  advice: string | null;
  clinicalNotes: string | null;
  followUpDate: IsoDate | null;
  signedAt: Date | null;
  signedBy: string | null;
  version: number;
  createdAt: Date;
  items: PrescriptionItem[];
  labOrders: LabOrderItem[];
}

export interface Certificate {
  id: string;
  number: string;
  patientId: string;
  doctorId: string;
  kind: "FITNESS" | "MEDICAL_LEAVE" | "OTHER";
  body: string;
  fromDate: IsoDate | null;
  toDate: IsoDate | null;
  signedAt: Date;
}

export interface MedicineTemplate {
  id: string;
  doctorId: string | null;
  name: string;
  items: Omit<PrescriptionItem, "id" | "allergyOverrideReason">[];
  version: number;
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Does a medicine name match an allergen? Substring match on normalised words, either way. */
export function allergyMatches(medicine: string, allergen: string): boolean {
  const m = norm(medicine);
  const a = norm(allergen);
  if (!m || !a || a.length < 3) return false;
  return m.includes(a) || a.split(" ").some((w) => w.length >= 4 && m.split(" ").includes(w));
}

/**
 * Warn-level checks: allergy match, duplicate medicine, very long duration.
 * The system records decisions; it does not suggest medicines or doses.
 */
export function prescriptionWarnings(items: Pick<PrescriptionItem, "medicineName" | "durationDays">[], allergens: string[]): Warning[] {
  const out: Warning[] = [];
  items.forEach((item, i) => {
    for (const a of allergens) {
      if (allergyMatches(item.medicineName, a)) {
        out.push({ code: `ALLERGY_${i}`, message: "w.rx.allergy", params: { medicine: item.medicineName, allergen: a } });
        break;
      }
    }
    if (item.durationDays > limits.prescription.longDurationDays) {
      out.push({ code: `LONG_DURATION_${i}`, message: "w.rx.longDuration", params: { medicine: item.medicineName, days: item.durationDays } });
    }
  });
  const seen = new Map<string, number>();
  items.forEach((item, i) => {
    const k = norm(item.medicineName);
    if (seen.has(k)) out.push({ code: `DUPLICATE_${i}`, message: "w.rx.duplicate", params: { medicine: item.medicineName } });
    else seen.set(k, i);
  });
  return out;
}
