import { limits } from "@/shared/config/limits";
import { sha256 } from "@/shared/crypto";
import type { WhatsAppRepository } from "../repositories/whatsapp.repository";
import type { PatientService } from "@/modules/patients/services/patient.service";

export type DocLinkCheck =
  | { ok: true; fileKey: string; fileName: string; patientId: string }
  | { ok: false; reason: "NOT_FOUND" | "EXPIRED" | "LOCKED" | "WRONG_DOB" };

/** Short-lived links that need the patient's date of birth before opening. */
export class DocLinkService {
  constructor(private readonly repo: WhatsAppRepository, private readonly patients: PatientService) {}

  async check(token: string, dob: string, now = new Date()): Promise<DocLinkCheck> {
    const link = await this.repo.findDocLink(sha256(token));
    if (!link) return { ok: false, reason: "NOT_FOUND" };
    if (link.expiresAt <= now) return { ok: false, reason: "EXPIRED" };
    if (link.attempts >= limits.documentLink.maxDobAttempts) return { ok: false, reason: "LOCKED" };
    if (link.requiresDob) {
      const patient = await this.patients.get(link.patientId);
      if (!patient.dob || patient.dob !== dob) {
        await this.repo.failDocLinkAttempt(link.id);
        return { ok: false, reason: "WRONG_DOB" };
      }
    }
    await this.repo.useDocLink(link.id);
    return { ok: true, fileKey: link.fileKey, fileName: link.fileName, patientId: link.patientId };
  }
}
