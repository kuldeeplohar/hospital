import type { TenantDbOrTx } from "@/shared/db/tenant";
import type { Prisma } from "@/generated/tenant/client";
import { BlockedError, StaleVersionError, isExclusionViolation, isUniqueViolation } from "@/shared/errors";
import type { AdmissionRow, IpdRepository, MedOrderRow, SummaryRow, WardRow } from "./ipd.repository";

type AdmRow = Prisma.AdmissionGetPayload<{ include: { stays: true } }>;
const toAdm = (r: AdmRow): AdmissionRow => ({
  id: r.id, branchId: r.branchId, number: r.number, patientId: r.patientId, encounterId: r.encounterId, admittingDoctorId: r.admittingDoctorId, reason: r.reason, status: r.status,
  admittedAt: r.admittedAt, dischargedAt: r.dischargedAt, version: r.version,
  stays: r.stays.map((s) => ({ id: s.id, bedId: s.bedId, startAt: s.startAt, endAt: s.endAt, dailyChargePaise: s.dailyChargePaise })),
});
const toOrder = (r: Prisma.MedicationOrderGetPayload<object>): MedOrderRow => ({ id: r.id, admissionId: r.admissionId, medicineName: r.medicineName, dose: r.dose, route: r.route, times: r.times, instructions: r.instructions, status: r.status, startAt: r.startAt });

export class PrismaIpdRepository implements IpdRepository {
  constructor(private readonly db: TenantDbOrTx) {}

  async wards(branchId?: string): Promise<WardRow[]> {
    const rows = await this.db.ward.findMany({ where: { active: true, ...(branchId ? { branchId } : {}) }, include: { beds: { where: { active: true }, orderBy: { code: "asc" } } }, orderBy: { name: "asc" } });
    return rows.map((w) => ({ id: w.id, name: w.name, type: w.type, dailyChargePaise: w.dailyChargePaise, beds: w.beds.map((b) => ({ id: b.id, wardId: b.wardId, code: b.code, status: b.status, version: b.version })) }));
  }
  createWard(data: { branchId: string; name: string; type: string; dailyChargePaise: number }, actorId: string) {
    return this.db.ward.create({ data: { ...data, createdBy: actorId }, select: { id: true } });
  }
  async addBed(data: { wardId: string; code: string }, actorId: string) {
    try {
      return await this.db.bed.create({ data: { ...data, createdBy: actorId }, select: { id: true } });
    } catch (e) {
      if (isUniqueViolation(e)) throw new BlockedError("CODE_EXISTS", "v.billing.codeExists", "code");
      throw e;
    }
  }
  async findBed(id: string) {
    const b = await this.db.bed.findUnique({ where: { id }, include: { ward: true } });
    return b ? { id: b.id, wardId: b.wardId, code: b.code, status: b.status, version: b.version, dailyChargePaise: b.ward.dailyChargePaise, branchId: b.ward.branchId } : null;
  }
  async setBedStatus(id: string, from: string[], to: string) {
    const r = await this.db.bed.updateMany({ where: { id, status: { in: from } }, data: { status: to, version: { increment: 1 } } });
    return r.count === 1;
  }
  async createAdmission(data: Parameters<IpdRepository["createAdmission"]>[0], actorId: string) {
    try {
      return await this.db.admission.create({ data: { ...data, createdBy: actorId }, select: { id: true } });
    } catch (e) {
      if (isUniqueViolation(e)) throw new BlockedError("ALREADY_ADMITTED", "v.ipd.alreadyAdmitted", "patientId");
      throw e;
    }
  }
  async findAdmission(id: string) {
    const r = await this.db.admission.findUnique({ where: { id }, include: { stays: { orderBy: { startAt: "asc" } } } });
    return r ? toAdm(r) : null;
  }
  async activeAdmissions(branchId?: string) {
    return (await this.db.admission.findMany({ where: { status: "ADMITTED", ...(branchId ? { branchId } : {}) }, include: { stays: { orderBy: { startAt: "asc" } } }, orderBy: { admittedAt: "asc" } })).map(toAdm);
  }
  async admissionsForPatient(patientIds: string[]) {
    return (await this.db.admission.findMany({ where: { patientId: { in: patientIds } }, include: { stays: true }, orderBy: { admittedAt: "desc" } })).map(toAdm);
  }
  async openStay(data: { admissionId: string; bedId: string; startAt: Date; dailyChargePaise: number }, actorId: string) {
    try {
      return await this.db.bedStay.create({ data: { ...data, createdBy: actorId }, select: { id: true } });
    } catch (e) {
      if (isExclusionViolation(e)) throw new BlockedError("BED_OCCUPIED", "v.ipd.bedOccupied", "bedId");
      throw e;
    }
  }
  async closeStay(admissionId: string, endAt: Date) {
    const open = await this.db.bedStay.findFirst({ where: { admissionId, endAt: null } });
    if (!open) return null;
    await this.db.bedStay.update({ where: { id: open.id }, data: { endAt } });
    return { bedId: open.bedId };
  }
  async discharge(id: string, expectedVersion: number, at: Date) {
    const r = await this.db.admission.updateMany({ where: { id, version: expectedVersion, status: "ADMITTED" }, data: { status: "DISCHARGED", dischargedAt: at, version: { increment: 1 } } });
    if (r.count === 0) throw new StaleVersionError();
  }
  addMedOrder(data: Omit<MedOrderRow, "id" | "status">, actorId: string) {
    return this.db.medicationOrder.create({ data: { ...data, orderedBy: actorId }, select: { id: true } });
  }
  async medOrders(admissionId: string) {
    return (await this.db.medicationOrder.findMany({ where: { admissionId }, orderBy: { createdAt: "asc" } })).map(toOrder);
  }
  async findMedOrder(id: string) {
    const r = await this.db.medicationOrder.findUnique({ where: { id } });
    return r ? toOrder(r) : null;
  }
  async stopMedOrder(id: string, at: Date) {
    await this.db.medicationOrder.updateMany({ where: { id, status: "ACTIVE" }, data: { status: "STOPPED", stoppedAt: at } });
  }
  async stopAllMedOrders(admissionId: string, at: Date) {
    const r = await this.db.medicationOrder.updateMany({ where: { admissionId, status: "ACTIVE" }, data: { status: "STOPPED", stoppedAt: at } });
    return r.count;
  }
  async recordDose(data: { orderId: string; admissionId: string; scheduledAt: Date; givenAt: Date; status: string; reason: string | null }, actorId: string) {
    try {
      await this.db.medicationAdministration.create({ data: { ...data, givenBy: actorId } });
    } catch (e) {
      if (isUniqueViolation(e)) throw new BlockedError("DOSE_ALREADY_RECORDED", "v.ipd.doseRecorded", "scheduledAt");
      throw e;
    }
  }
  doses(admissionId: string, from: Date, to: Date) {
    return this.db.medicationAdministration.findMany({ where: { admissionId, scheduledAt: { gte: from, lt: to } }, select: { orderId: true, scheduledAt: true, givenAt: true, status: true, givenBy: true }, orderBy: { scheduledAt: "asc" } });
  }
  async addNote(data: { admissionId: string; kind: string; note: string }, actorId: string) {
    await this.db.nursingNote.create({ data: { ...data, createdBy: actorId } });
  }
  notes(admissionId: string) {
    return this.db.nursingNote.findMany({ where: { admissionId }, orderBy: { createdAt: "desc" }, take: 100, select: { kind: true, note: true, createdBy: true, createdAt: true } });
  }
  async summary(admissionId: string) {
    return (await this.db.dischargeSummary.findUnique({ where: { admissionId } })) as SummaryRow | null;
  }
  async saveSummary(admissionId: string, data: Omit<SummaryRow, "id" | "admissionId" | "status" | "signedAt" | "version">, actorId: string) {
    return (await this.db.dischargeSummary.upsert({ where: { admissionId }, create: { admissionId, ...data, createdBy: actorId }, update: { ...data, version: { increment: 1 } } })) as SummaryRow;
  }
  async signSummary(admissionId: string, expectedVersion: number, by: string) {
    const r = await this.db.dischargeSummary.updateMany({ where: { admissionId, version: expectedVersion, status: "DRAFT" }, data: { status: "SIGNED", signedBy: by, signedAt: new Date(), version: { increment: 1 } } });
    if (r.count === 0) throw new StaleVersionError();
  }
}
