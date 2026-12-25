import type { TenantDbOrTx } from "@/shared/db/tenant";
import type { Prisma } from "@/generated/tenant/client";
import { toJson } from "@/modules/core/repositories/core.prisma.repository";
import { dateToDb, dbToDate } from "@/shared/dates";
import { StaleVersionError } from "@/shared/errors";
import type { Encounter, QueueRow, QueueToken, TokenStatus } from "../domain/types";
import type { OpdRepository, VitalsRecord } from "./opd.repository";

const toEncounter = (r: Prisma.EncounterGetPayload<object>): Encounter => ({
  id: r.id, branchId: r.branchId, patientId: r.patientId, doctorId: r.doctorId, appointmentId: r.appointmentId, type: r.type,
  status: r.status, businessDate: dbToDate(r.businessDate), createdAt: r.createdAt,
});
const toToken = (r: Prisma.QueueTokenGetPayload<object>): QueueToken => ({
  id: r.id, branchId: r.branchId, doctorId: r.doctorId, businessDate: dbToDate(r.businessDate), number: r.number, label: r.label,
  patientId: r.patientId, appointmentId: r.appointmentId, encounterId: r.encounterId, status: r.status, priority: r.priority, room: r.room,
  calledAt: r.calledAt, version: r.version, createdAt: r.createdAt,
});
const num = (d: Prisma.Decimal | null) => (d === null ? undefined : Number(d));
const toVitals = (r: Prisma.VitalsGetPayload<object>): VitalsRecord => ({
  id: r.id, patientId: r.patientId, encounterId: r.encounterId, recordedAt: r.recordedAt, createdBy: r.createdBy, warningNotes: r.warningNotes,
  heightCm: num(r.heightCm), weightKg: num(r.weightKg), temperatureC: num(r.temperatureC), pulse: r.pulse ?? undefined, respRate: r.respRate ?? undefined,
  systolic: r.systolic ?? undefined, diastolic: r.diastolic ?? undefined, spo2: r.spo2 ?? undefined, bloodSugar: r.bloodSugar ?? undefined, painScore: r.painScore ?? undefined,
});

export class PrismaOpdRepository implements OpdRepository {
  constructor(private readonly db: TenantDbOrTx) {}

  async createEncounter(data: Parameters<OpdRepository["createEncounter"]>[0], actorId: string) {
    return toEncounter(await this.db.encounter.create({ data: { ...data, businessDate: dateToDb(data.businessDate), createdBy: actorId } }));
  }
  async findEncounter(id: string) {
    const r = await this.db.encounter.findUnique({ where: { id } });
    return r ? toEncounter(r) : null;
  }
  async closeEncounter(id: string) {
    await this.db.encounter.updateMany({ where: { id, status: "OPEN" }, data: { status: "CLOSED", closedAt: new Date() } });
  }
  async encountersForPatient(patientIds: string[], limit: number) {
    return (await this.db.encounter.findMany({ where: { patientId: { in: patientIds } }, orderBy: { createdAt: "desc" }, take: limit })).map(toEncounter);
  }
  async createToken(data: Parameters<OpdRepository["createToken"]>[0], actorId: string) {
    return toToken(await this.db.queueToken.create({ data: { ...data, businessDate: dateToDb(data.businessDate), createdBy: actorId } }));
  }
  async findToken(id: string) {
    const r = await this.db.queueToken.findUnique({ where: { id } });
    return r ? toToken(r) : null;
  }
  async tokenForEncounter(encounterId: string) {
    const r = await this.db.queueToken.findFirst({ where: { encounterId } });
    return r ? toToken(r) : null;
  }
  async moveToken(id: string, expectedVersion: number, from: TokenStatus, to: TokenStatus) {
    const res = await this.db.queueToken.updateMany({
      where: { id, version: expectedVersion, status: from },
      data: {
        status: to,
        version: { increment: 1 },
        ...(to === "CALLED" ? { calledAt: new Date() } : {}),
        ...(to === "DONE" ? { completedAt: new Date() } : {}),
      },
    });
    if (res.count === 0) throw new StaleVersionError();
    return toToken(await this.db.queueToken.findUniqueOrThrow({ where: { id } }));
  }
  async queue({ businessDate, doctorId, includeDone, branchId }: { businessDate: string; doctorId?: string; includeDone?: boolean; branchId?: string }): Promise<QueueRow[]> {
    const rows = await this.db.queueToken.findMany({
      where: { businessDate: dateToDb(businessDate), ...(branchId ? { branchId } : {}), ...(doctorId ? { doctorId } : {}), ...(includeDone ? {} : { status: { in: ["WAITING", "CALLED", "IN_CONSULTATION", "SKIPPED"] } }) },
      orderBy: { number: "asc" },
      take: 500,
    });
    if (!rows.length) return [];
    const [patients, doctors, vitals] = await Promise.all([
      this.db.patient.findMany({ where: { id: { in: rows.map((r) => r.patientId) } }, select: { id: true, name: true, uhid: true } }),
      this.db.doctor.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.doctorId))] } }, select: { id: true, name: true } }),
      this.db.vitals.findMany({ where: { encounterId: { in: rows.map((r) => r.encounterId) } }, select: { encounterId: true } }),
    ]);
    const p = new Map(patients.map((x) => [x.id, x]));
    const d = new Map(doctors.map((x) => [x.id, x.name]));
    const v = new Set(vitals.map((x) => x.encounterId));
    return rows.map((r) => ({
      ...toToken(r), patientName: p.get(r.patientId)?.name ?? "", patientUhid: p.get(r.patientId)?.uhid ?? "", doctorName: d.get(r.doctorId) ?? "", hasVitals: v.has(r.encounterId),
    }));
  }
  async addVitals(data: Parameters<OpdRepository["addVitals"]>[0], actorId: string) {
    const { warningNotes, ...rest } = data;
    return toVitals(await this.db.vitals.create({ data: { ...rest, warningNotes: toJson(warningNotes), createdBy: actorId } }));
  }
  async vitalsForPatient(patientIds: string[], limit: number) {
    return (await this.db.vitals.findMany({ where: { patientId: { in: patientIds } }, orderBy: { recordedAt: "desc" }, take: limit })).map(toVitals);
  }
}
