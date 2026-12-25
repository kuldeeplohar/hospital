import { createHmac, randomInt } from "node:crypto";
import type { CoreRepositories } from "@/modules/core/repositories/core.repository";
import type { SettingsService } from "@/modules/core/services/settings.service";
import type { PatientRepository } from "@/modules/patients/repositories/patient.repository";
import type { MessagingService } from "@/modules/whatsapp/services/messaging.service";
import { randomToken, safeEqual, sha256 } from "@/shared/crypto";
import { BlockedError, ValidationError } from "@/shared/errors";
import type { UnitOfWork } from "@/shared/uow";
import { normalizeIndianMobile } from "@/shared/validation/checks";
import { LOGIN_CODE_MAX_ATTEMPTS, LOGIN_CODE_TTL_MS, LOGIN_CODE_WINDOW_MS, LOGIN_CODES_PER_WINDOW, PATIENT_SESSION_TTL_MS, isLoginCode } from "../domain/types";
import type { PatientAppRepository } from "../repositories/patient-app.repository";

type Repos = Pick<CoreRepositories, "audit"> & { patientApp: PatientAppRepository; patients: Pick<PatientRepository, "findByPhone"> };

export interface PatientAppOptions {
  /** Keyed hash for login codes; never stored in plain text. */
  secret: string;
  /** Tests pass a fixed generator; production uses a CSPRNG. */
  newCode?: () => string;
}

/**
 * Patient app sign-in by a one-time code sent on WhatsApp to a number that
 * belongs to at least one registered patient. The reply is the same whether
 * or not the number is registered, so the form cannot be used to find out
 * who is a patient. Codes are kept only as keyed hashes, expire in five
 * minutes and lock after five wrong tries.
 */
export class PatientAppService {
  private readonly newCode: () => string;

  constructor(
    private readonly repos: Repos,
    private readonly uow: UnitOfWork<Repos & Record<string, unknown>>,
    private readonly messaging: MessagingService,
    private readonly settings: SettingsService,
    private readonly opts: PatientAppOptions,
  ) {
    this.newCode = opts.newCode ?? (() => String(randomInt(100_000, 1_000_000)));
  }

  private hash(phone: string, code: string) {
    if (this.opts.secret.length < 32) throw new Error("Patient app secret is not configured");
    return createHmac("sha256", this.opts.secret).update(`${phone}:${code}`).digest("hex");
  }

  private phoneOf(raw: string): string {
    const phone = normalizeIndianMobile(raw);
    if (!phone) throw new ValidationError({ phone: ["v.mobile.invalid"] });
    return phone;
  }

  /** Always resolves the same way for unknown numbers (no enumeration). Rate limited per number. */
  async requestCode(rawPhone: string, language: "en" | "hi"): Promise<void> {
    const phone = this.phoneOf(rawPhone);
    const recent = await this.repos.patientApp.codesSince(phone, new Date(Date.now() - LOGIN_CODE_WINDOW_MS));
    if (recent >= LOGIN_CODES_PER_WINDOW) throw new BlockedError("TOO_MANY_CODES", "v.app.tooManyCodes", "phone");
    const patients = (await this.repos.patients.findByPhone(phone)).filter((p) => !p.mergedIntoId);
    if (!patients.length) return;
    const code = this.newCode();
    const profile = await this.settings.get("clinic.profile");
    await this.uow.run(async (r) => {
      await r.patientApp.createCode({ phone, codeHash: this.hash(phone, code), expiresAt: new Date(Date.now() + LOGIN_CODE_TTL_MS) });
      await this.messaging.enqueueTemplate(r, {
        branchId: null, kind: "login-code", toPhone: phone, patientId: patients[0]!.id, template: "login_code", language,
        variables: [profile.displayName, code], dedupeKey: `login:${phone}:${randomToken(8)}`,
      });
    });
  }

  /** Returns a new session token (store it only in an httpOnly cookie). */
  async verifyCode(rawPhone: string, code: string): Promise<{ token: string; expiresAt: Date }> {
    const phone = this.phoneOf(rawPhone);
    if (!isLoginCode(code)) throw new ValidationError({ code: ["v.app.codeFormat"] });
    const outcome = await this.uow.run(async (r) => {
      const row = await r.patientApp.latestOpenCode(phone);
      if (!row || row.expiresAt <= new Date() || row.attempts >= LOGIN_CODE_MAX_ATTEMPTS) return { ok: false as const };
      if (!safeEqual(row.codeHash, this.hash(phone, code))) {
        await r.patientApp.addAttempt(row.id); // committed: wrong tries count even though sign-in fails
        return { ok: false as const };
      }
      if (!(await r.patientApp.consumeCode(row.id))) return { ok: false as const };
      const token = randomToken(32);
      const expiresAt = new Date(Date.now() + PATIENT_SESSION_TTL_MS);
      await r.patientApp.createSession({ tokenHash: sha256(token), phone, expiresAt });
      await r.audit.append({ id: `patient-app:${sha256(phone).slice(0, 12)}`, userId: null, name: "Patient app", branchId: "", permissions: new Set(), ip: null, requestId: "patient-app" }, { action: "patient-app.sign-in", entity: "PatientAppSession", entityId: null });
      return { ok: true as const, token, expiresAt };
    });
    if (!outcome.ok) throw new BlockedError("CODE_INVALID", "v.app.codeInvalid", "code");
    return { token: outcome.token, expiresAt: outcome.expiresAt };
  }

  /** The phone behind a valid session, or null. */
  async session(token: string | undefined): Promise<{ phone: string } | null> {
    if (!token || token.length < 20 || token.length > 200) return null;
    const s = await this.repos.patientApp.findSession(sha256(token));
    if (!s || s.revokedAt || s.expiresAt <= new Date()) return null;
    await this.repos.patientApp.touchSession(s.id);
    return { phone: s.phone };
  }

  async signOut(token: string | undefined) {
    if (token) await this.repos.patientApp.revokeSession(sha256(token));
  }

  /** Every active patient record on this number (a family often shares one phone). */
  async family(phone: string) {
    return (await this.repos.patients.findByPhone(phone)).filter((p) => !p.mergedIntoId);
  }
}
