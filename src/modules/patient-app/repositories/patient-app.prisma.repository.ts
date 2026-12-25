import type { TenantDbOrTx } from "@/shared/db/tenant";
import type { LoginCodeRow, PatientAppRepository } from "./patient-app.repository";

export class PrismaPatientAppRepository implements PatientAppRepository {
  constructor(private readonly db: TenantDbOrTx) {}

  codesSince(phone: string, since: Date) {
    return this.db.patientLoginCode.count({ where: { phone, createdAt: { gte: since } } });
  }
  async createCode(data: { phone: string; codeHash: string; expiresAt: Date }) {
    await this.db.patientLoginCode.create({ data });
  }
  async latestOpenCode(phone: string) {
    const rows = await this.db.$queryRaw<LoginCodeRow[]>`
      SELECT id, phone, "codeHash", "expiresAt", attempts, "consumedAt", "createdAt" FROM "PatientLoginCode"
      WHERE phone = ${phone} AND "consumedAt" IS NULL ORDER BY "createdAt" DESC LIMIT 1 FOR UPDATE`;
    return rows[0] ?? null;
  }
  async addAttempt(id: string) {
    await this.db.patientLoginCode.update({ where: { id }, data: { attempts: { increment: 1 } } });
  }
  async consumeCode(id: string) {
    const r = await this.db.patientLoginCode.updateMany({ where: { id, consumedAt: null }, data: { consumedAt: new Date() } });
    return r.count === 1;
  }
  async createSession(data: { tokenHash: string; phone: string; expiresAt: Date }) {
    await this.db.patientAppSession.create({ data });
  }
  async findSession(tokenHash: string) {
    return this.db.patientAppSession.findUnique({ where: { tokenHash }, select: { id: true, phone: true, expiresAt: true, revokedAt: true } });
  }
  async touchSession(id: string) {
    await this.db.patientAppSession.update({ where: { id }, data: { lastSeenAt: new Date() } });
  }
  async revokeSession(tokenHash: string) {
    await this.db.patientAppSession.updateMany({ where: { tokenHash, revokedAt: null }, data: { revokedAt: new Date() } });
  }
}
