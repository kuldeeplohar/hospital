import type { Prisma } from "@/generated/tenant/client";
import type { TenantDbOrTx } from "@/shared/db/tenant";
import { BlockedError, StaleVersionError, isUniqueViolation } from "@/shared/errors";
import type { EmergencyRepository, ErCaseRow, MlcRow, MonitoringRow } from "./emergency.repository";

const toCase = (r: Prisma.EmergencyCaseGetPayload<object>): ErCaseRow => ({
  id: r.id, branchId: r.branchId, number: r.number, patientId: r.patientId, encounterId: r.encounterId, arrivedAt: r.arrivedAt, complaint: r.complaint, broughtBy: r.broughtBy,
  triageLevel: r.triageLevel, triagedAt: r.triagedAt, status: r.status, outcome: r.outcome, outcomeNote: r.outcomeNote, closedAt: r.closedAt,
  admissionId: r.admissionId, version: r.version,
});
const toMon = (r: Prisma.MonitoringEntryGetPayload<object>): MonitoringRow => ({
  id: r.id, recordedAt: r.recordedAt, pulse: r.pulse, systolic: r.systolic, diastolic: r.diastolic, spo2: r.spo2, respRate: r.respRate,
  temperatureC: r.temperatureC === null ? null : Number(r.temperatureC), gcs: r.gcs, fio2: r.fio2, ventMode: r.ventMode, intakeMl: r.intakeMl, outputMl: r.outputMl,
  note: r.note, recordedBy: r.recordedBy,
});

export class PrismaEmergencyRepository implements EmergencyRepository {
  constructor(private readonly db: TenantDbOrTx) {}

  async createCase(data: Parameters<EmergencyRepository["createCase"]>[0], actorId: string) {
    try {
      return toCase(await this.db.emergencyCase.create({ data: { ...data, createdBy: actorId } }));
    } catch (e) {
      if (isUniqueViolation(e)) throw new BlockedError("ER_ALREADY_OPEN", "v.er.alreadyOpen", "patientId");
      throw e;
    }
  }
  async findCase(id: string) {
    const r = await this.db.emergencyCase.findUnique({ where: { id } });
    return r ? toCase(r) : null;
  }
  async openCases(branchId?: string) {
    return (await this.db.emergencyCase.findMany({ where: { status: { not: "CLOSED" }, ...(branchId ? { branchId } : {}) }, orderBy: { arrivedAt: "asc" }, take: 200 })).map(toCase);
  }
  async casesForPatients(patientIds: string[], limit: number) {
    return (await this.db.emergencyCase.findMany({ where: { patientId: { in: patientIds } }, orderBy: { arrivedAt: "desc" }, take: limit })).map(toCase);
  }
  async closedSince(since: Date) {
    return (await this.db.emergencyCase.findMany({ where: { status: "CLOSED", closedAt: { gte: since } }, orderBy: { closedAt: "desc" }, take: 200 })).map(toCase);
  }
  async updateCase(id: string, expectedVersion: number, data: Parameters<EmergencyRepository["updateCase"]>[2]) {
    const r = await this.db.emergencyCase.updateMany({ where: { id, version: expectedVersion }, data: { ...data, version: { increment: 1 } } });
    if (r.count === 0) throw new StaleVersionError();
    return toCase((await this.db.emergencyCase.findUnique({ where: { id } }))!);
  }
  async fileMlc(data: Omit<MlcRow, "id" | "addenda">) {
    try {
      return await this.db.mlcRecord.create({ data, select: { id: true } });
    } catch (e) {
      if (isUniqueViolation(e)) throw new BlockedError("MLC_EXISTS", "v.er.mlcExists");
      throw e;
    }
  }
  async mlcForCase(caseId: string) {
    const m = await this.db.mlcRecord.findUnique({ where: { caseId } });
    if (!m) return null;
    const addenda = await this.db.mlcAddendum.findMany({ where: { mlcId: m.id }, orderBy: { createdAt: "asc" } });
    return { ...m, addenda: addenda.map((a) => ({ id: a.id, note: a.note, createdBy: a.createdBy, createdAt: a.createdAt })) };
  }
  async addMlcAddendum(mlcId: string, note: string, actorId: string) {
    await this.db.mlcAddendum.create({ data: { mlcId, note, createdBy: actorId } });
  }
  async addMonitoring(data: Parameters<EmergencyRepository["addMonitoring"]>[0]) {
    return this.db.monitoringEntry.create({ data, select: { id: true } });
  }
  async monitoring(encounterId: string, limit: number) {
    return (await this.db.monitoringEntry.findMany({ where: { encounterId }, orderBy: { recordedAt: "desc" }, take: limit })).map(toMon);
  }
}
