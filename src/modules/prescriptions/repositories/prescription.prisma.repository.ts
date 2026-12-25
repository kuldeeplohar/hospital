import type { TenantDbOrTx } from "@/shared/db/tenant";
import type { Prisma } from "@/generated/tenant/client";
import { dateToDb, dbToDate } from "@/shared/dates";
import { StaleVersionError } from "@/shared/errors";
import type { Certificate, MedicineTemplate, Prescription } from "../domain/types";
import type { PrescriptionRepository, RxContent } from "./prescription.repository";

const include = { items: { orderBy: { sortOrder: "asc" as const } }, labOrders: true } as const;
type Row = Prisma.PrescriptionGetPayload<{ include: typeof include }>;

const toRx = (r: Row): Prescription => ({
  id: r.id, branchId: r.branchId, encounterId: r.encounterId, patientId: r.patientId, doctorId: r.doctorId, status: r.status,
  versionNo: r.versionNo, previousVersionId: r.previousVersionId, supersededAt: r.supersededAt, amendmentReason: r.amendmentReason,
  complaints: r.complaints, findings: r.findings, diagnosis: r.diagnosis, advice: r.advice, clinicalNotes: r.clinicalNotes,
  followUpDate: r.followUpDate ? dbToDate(r.followUpDate) : null, signedAt: r.signedAt, signedBy: r.signedBy, version: r.version, createdAt: r.createdAt,
  items: r.items.map((i) => ({ id: i.id, medicineName: i.medicineName, dose: i.dose, frequency: i.frequency, durationDays: i.durationDays, route: i.route, instructions: i.instructions, allergyOverrideReason: i.allergyOverrideReason })),
  labOrders: r.labOrders.map((l) => ({ testName: l.testName, notes: l.notes })),
});
const toCert = (r: Prisma.CertificateGetPayload<object>): Certificate => ({
  id: r.id, number: r.number, patientId: r.patientId, doctorId: r.doctorId, kind: r.kind, body: r.body,
  fromDate: r.fromDate ? dbToDate(r.fromDate) : null, toDate: r.toDate ? dbToDate(r.toDate) : null, signedAt: r.signedAt,
});
const toTemplate = (r: Prisma.MedicineTemplateGetPayload<object>): MedicineTemplate => ({
  id: r.id, doctorId: r.doctorId, name: r.name, items: r.items as unknown as MedicineTemplate["items"], version: r.version,
});
const content = (c: Partial<RxContent>) => ({
  complaints: c.complaints ?? null, findings: c.findings ?? null, diagnosis: c.diagnosis ?? null, advice: c.advice ?? null,
  clinicalNotes: c.clinicalNotes ?? null, followUpDate: c.followUpDate ? dateToDb(c.followUpDate) : null,
});

export class PrismaPrescriptionRepository implements PrescriptionRepository {
  constructor(private readonly db: TenantDbOrTx) {}

  async createDraft(data: Parameters<PrescriptionRepository["createDraft"]>[0], actorId: string) {
    const r = await this.db.prescription.create({
      data: {
        branchId: data.branchId, encounterId: data.encounterId, patientId: data.patientId, doctorId: data.doctorId, versionNo: data.versionNo,
        previousVersionId: data.previousVersionId, amendmentReason: data.amendmentReason, ...content(data), createdBy: actorId,
      },
      include,
    });
    return toRx(r);
  }
  async findById(id: string) {
    const r = await this.db.prescription.findUnique({ where: { id }, include });
    return r ? toRx(r) : null;
  }
  async latestForEncounter(encounterId: string) {
    const r = await this.db.prescription.findFirst({ where: { encounterId }, orderBy: { versionNo: "desc" }, include });
    return r ? toRx(r) : null;
  }
  async updateDraft(id: string, expectedVersion: number, c: RxContent) {
    const res = await this.db.prescription.updateMany({ where: { id, version: expectedVersion, status: "DRAFT" }, data: { ...content(c), version: { increment: 1 } } });
    if (res.count === 0) throw new StaleVersionError();
  }
  async replaceItems(id: string, items: Prescription["items"], labOrders: Prescription["labOrders"]) {
    await this.db.prescriptionItem.deleteMany({ where: { prescriptionId: id } });
    await this.db.prescriptionLabOrder.deleteMany({ where: { prescriptionId: id } });
    if (items.length) {
      await this.db.prescriptionItem.createMany({
        data: items.map((i, idx) => ({ prescriptionId: id, sortOrder: idx, medicineName: i.medicineName, dose: i.dose, frequency: i.frequency, durationDays: i.durationDays, route: i.route, instructions: i.instructions, allergyOverrideReason: i.allergyOverrideReason })),
      });
    }
    if (labOrders.length) await this.db.prescriptionLabOrder.createMany({ data: labOrders.map((l) => ({ prescriptionId: id, testName: l.testName, notes: l.notes })) });
  }
  async sign(id: string, expectedVersion: number, signedBy: string, at: Date) {
    const res = await this.db.prescription.updateMany({ where: { id, version: expectedVersion, status: "DRAFT" }, data: { status: "SIGNED", signedBy, signedAt: at, version: { increment: 1 } } });
    if (res.count === 0) throw new StaleVersionError();
  }
  async markSuperseded(id: string, at: Date) {
    await this.db.prescription.updateMany({ where: { id, supersededAt: null }, data: { supersededAt: at } });
  }
  async listForPatient(patientIds: string[], limit: number) {
    const rows = await this.db.prescription.findMany({ where: { patientId: { in: patientIds } }, orderBy: [{ createdAt: "desc" }], take: limit, include });
    return rows.map(toRx);
  }
  async signedWithFollowUpOn(date: string) {
    const rows = await this.db.prescription.findMany({ where: { status: "SIGNED", supersededAt: null, followUpDate: dateToDb(date) }, include, take: 1000 });
    return rows.map(toRx);
  }
  async templates(doctorId: string | null) {
    const rows = await this.db.medicineTemplate.findMany({ where: { OR: [{ doctorId }, { doctorId: null }] }, orderBy: { name: "asc" } });
    return rows.map(toTemplate);
  }
  async saveTemplate(data: { id?: string; branchId: string; doctorId: string | null; name: string; items: MedicineTemplate["items"] }, actorId: string) {
    const items = data.items as unknown as Prisma.InputJsonValue;
    const r = data.id
      ? await this.db.medicineTemplate.update({ where: { id: data.id }, data: { name: data.name, items, version: { increment: 1 } } })
      : await this.db.medicineTemplate.create({ data: { branchId: data.branchId, doctorId: data.doctorId, name: data.name, items, createdBy: actorId } });
    return toTemplate(r);
  }
  async deleteTemplate(id: string) {
    await this.db.medicineTemplate.delete({ where: { id } });
  }
  async createCertificate(data: Parameters<PrescriptionRepository["createCertificate"]>[0], actorId: string) {
    const r = await this.db.certificate.create({
      data: {
        branchId: data.branchId, number: data.number, patientId: data.patientId, encounterId: data.encounterId, doctorId: data.doctorId, kind: data.kind,
        body: data.body, fromDate: data.fromDate ? dateToDb(data.fromDate) : null, toDate: data.toDate ? dateToDb(data.toDate) : null, signedAt: data.signedAt, createdBy: actorId,
      },
    });
    return toCert(r);
  }
  async findCertificate(id: string) {
    const r = await this.db.certificate.findUnique({ where: { id } });
    return r ? toCert(r) : null;
  }
  async certificatesForPatient(patientIds: string[]) {
    return (await this.db.certificate.findMany({ where: { patientId: { in: patientIds } }, orderBy: { signedAt: "desc" }, take: 50 })).map(toCert);
  }
}
