export interface LoginCodeRow { id: string; phone: string; codeHash: string; expiresAt: Date; attempts: number; consumedAt: Date | null; createdAt: Date }
export interface PatientSessionRow { id: string; phone: string; expiresAt: Date; revokedAt: Date | null }

export interface PatientAppRepository {
  codesSince(phone: string, since: Date): Promise<number>;
  createCode(data: { phone: string; codeHash: string; expiresAt: Date }): Promise<void>;
  /** Newest unconsumed code for the phone, locked for update. */
  latestOpenCode(phone: string): Promise<LoginCodeRow | null>;
  addAttempt(id: string): Promise<void>;
  consumeCode(id: string): Promise<boolean>;
  createSession(data: { tokenHash: string; phone: string; expiresAt: Date }): Promise<void>;
  findSession(tokenHash: string): Promise<PatientSessionRow | null>;
  touchSession(id: string): Promise<void>;
  revokeSession(tokenHash: string): Promise<void>;
}
