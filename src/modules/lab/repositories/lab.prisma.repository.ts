import type { TenantDbOrTx } from "@/shared/db/tenant";
import type { Prisma } from "@/generated/tenant/client";
import { BlockedError, StaleVersionError, isUniqueViolation } from "@/shared/errors";
import type { Flag, LabOrderView, LabTest, Range } from "../domain/types";
import type { LabRepository, RadiologyView } from "./lab.repository";

const n = (d: Prisma.Decimal | null) => (d === null ? null : Number(d));
const toTest = (r: Prisma.LabTestGetPayload<object>): LabTest => ({ id: r.id, code: r.code, name: r.name, sampleType: r.sampleType, valueType: r.valueType as LabTest["valueType"], unit: r.unit, options: r.options, pricePaise: r.pricePaise, active: r.active, version: r.version });
const toRange = (r: Prisma.LabReferenceRangeGetPayload<object>): Range => ({ id: r.id, testId: r.testId, gender: r.gender, minAgeYears: r.minAgeYears, maxAgeYears: r.maxAgeYears, low: n(r.low), high: n(r.high), criticalLow: n(r.criticalLow), criticalHigh: n(r.criticalHigh), approvedBy: r.approvedBy, active: r.active });
const toRad = (r: Prisma.RadiologyOrderGetPayload<{ include: { files: true } }>): RadiologyView => ({
  id: r.id, number: r.number, patientId: r.patientId, encounterId: r.encounterId, modality: r.modality, studyName: r.studyName, status: r.status, reportText: r.reportText,
  approvedBy: r.approvedBy, approvedAt: r.approvedAt, version: r.version, createdAt: r.createdAt, files: r.files.map((f) => ({ id: f.id, fileKey: f.fileKey, fileName: f.fileName, mimeType: f.mimeType, sizeBytes: f.sizeBytes })),
});

export class PrismaLabRepository implements LabRepository {
  constructor(private readonly db: TenantDbOrTx) {}

  async tests(activeOnly = false) {
    return (await this.db.labTest.findMany({ where: activeOnly ? { active: true } : {}, orderBy: { name: "asc" } })).map(toTest);
  }
  async findTest(id: string) {
    const r = await this.db.labTest.findUnique({ where: { id } });
    return r ? toTest(r) : null;
  }
  async saveTest(data: Omit<LabTest, "id" | "version"> & { id?: string; version?: number }, actorId: string) {
    const { id, version, ...rest } = data;
    try {
      if (id) {
        const res = await this.db.labTest.updateMany({ where: { id, version: version ?? -1 }, data: { ...rest, version: { increment: 1 } } });
        if (res.count === 0) throw new StaleVersionError();
        return toTest(await this.db.labTest.findUniqueOrThrow({ where: { id } }));
      }
      return toTest(await this.db.labTest.create({ data: { ...rest, createdBy: actorId } }));
    } catch (e) {
      if (isUniqueViolation(e)) throw new BlockedError("CODE_EXISTS", "v.billing.codeExists", "code");
      throw e;
    }
  }
  async ranges(testId: string) {
    return (await this.db.labReferenceRange.findMany({ where: { testId }, orderBy: { createdAt: "asc" } })).map(toRange);
  }
  async addRange(data: Omit<Range, "id" | "approvedBy" | "active">, actorId: string) {
    return toRange(await this.db.labReferenceRange.create({ data: { ...data, createdBy: actorId } }));
  }
  async approveRange(id: string, approvedBy: string) {
    await this.db.labReferenceRange.update({ where: { id }, data: { approvedBy, approvedAt: new Date() } });
  }
  async createOrder(data: { branchId: string; number: string; patientId: string; encounterId: string; prescriptionId: string | null; testIds: string[] }, actorId: string) {
    const { testIds, ...rest } = data;
    const o = await this.db.labOrder.create({ data: { ...rest, createdBy: actorId, tests: { create: testIds.map((testId) => ({ testId })) } }, include: { tests: true } });
    return { id: o.id, orderTests: o.tests.map((t) => ({ id: t.id, testId: t.testId })) };
  }
  async findOrder(id: string): Promise<LabOrderView | null> {
    const o = await this.db.labOrder.findUnique({ where: { id }, include: { tests: { include: { result: true } } } });
    if (!o) return null;
    const [tests, samples, ranges] = await Promise.all([
      this.db.labTest.findMany({ where: { id: { in: o.tests.map((t) => t.testId) } } }),
      this.db.labSample.findMany({ where: { orderId: id }, orderBy: { createdAt: "asc" } }),
      this.db.labReferenceRange.findMany({ where: { testId: { in: o.tests.map((t) => t.testId) } } }),
    ]);
    return {
      id: o.id, number: o.number, patientId: o.patientId, encounterId: o.encounterId, status: o.status as LabOrderView["status"], approvedBy: o.approvedBy, approvedAt: o.approvedAt,
      createdAt: o.createdAt, version: o.version, samples: samples.map((s) => ({ id: s.id, barcode: s.barcode, sampleType: s.sampleType, collectedAt: s.collectedAt })),
      tests: o.tests.map((t) => {
        const test = tests.find((x) => x.id === t.testId)!;
        return {
          id: t.id, testId: t.testId, testName: test.name, unit: test.unit, valueType: test.valueType as LabTest["valueType"], options: test.options, sampleId: t.sampleId,
          result: t.result ? { valueNumber: n(t.result.valueNumber), valueText: t.result.valueText, flag: t.result.flag as Flag, criticalAckAt: t.result.criticalAckAt, enteredAt: t.result.enteredAt } : null,
          range: null,
          ranges: ranges.filter((r) => r.testId === t.testId).map(toRange),
        };
      }),
    };
  }
  async orderIdForTest(orderTestId: string) {
    return (await this.db.labOrderTest.findUnique({ where: { id: orderTestId }, select: { orderId: true } }))?.orderId ?? null;
  }
  async listOrders({ status, patientIds, limit }: { status?: string; patientIds?: string[]; limit: number }) {
    const rows = await this.db.labOrder.findMany({ where: { ...(status ? { status } : {}), ...(patientIds ? { patientId: { in: patientIds } } : {}) }, orderBy: { createdAt: "desc" }, take: limit, include: { _count: { select: { tests: true } } } });
    return rows.map((o) => ({ id: o.id, number: o.number, patientId: o.patientId, encounterId: o.encounterId, status: o.status as LabOrderView["status"], approvedBy: o.approvedBy, approvedAt: o.approvedAt, createdAt: o.createdAt, version: o.version, testCount: o._count.tests }));
  }
  async setStatus(id: string, expectedVersion: number | null, status: string, approval?: { by: string; at: Date }) {
    const res = await this.db.labOrder.updateMany({
      where: { id, ...(expectedVersion !== null ? { version: expectedVersion } : {}) },
      data: { status, ...(approval ? { approvedBy: approval.by, approvedAt: approval.at } : {}), version: { increment: 1 } },
    });
    if (res.count === 0) throw new StaleVersionError();
  }
  createSample(data: { orderId: string; barcode: string; sampleType: string; collectedBy: string }) {
    return this.db.labSample.create({ data: { ...data, collectedAt: new Date() }, select: { id: true } });
  }
  async attachSample(orderTestIds: string[], sampleId: string) {
    await this.db.labOrderTest.updateMany({ where: { id: { in: orderTestIds } }, data: { sampleId } });
  }
  async upsertResult(orderTestId: string, data: { valueNumber: number | null; valueText: string | null; flag: string; warningReason: string | null; enteredBy: string }) {
    await this.db.labResult.upsert({
      where: { orderTestId },
      create: { orderTestId, ...data, enteredAt: new Date() },
      update: { ...data, enteredAt: new Date(), criticalAckAt: null, criticalAckBy: null, version: { increment: 1 } },
    });
  }
  async ackCritical(orderTestId: string, by: string) {
    await this.db.labResult.update({ where: { orderTestId }, data: { criticalAckBy: by, criticalAckAt: new Date() } });
  }
  async previousNumeric(patientIds: string[], testId: string, excludeOrderId: string) {
    const r = await this.db.labResult.findFirst({
      where: { valueNumber: { not: null }, orderTest: { testId, orderId: { not: excludeOrderId }, order: { patientId: { in: patientIds }, status: "APPROVED" } } },
      orderBy: { enteredAt: "desc" },
    });
    return r ? n(r.valueNumber) : null;
  }
  async recordDelivery(kind: "LAB" | "RADIOLOGY", orderId: string, channel: string, actorId: string) {
    try {
      await this.db.reportDelivery.create({ data: { kind, orderId, channel, createdBy: actorId } });
    } catch (e) {
      if (String((e as Error).message).includes("SETU_NOT_APPROVED")) throw new BlockedError("NOT_APPROVED", "v.lab.notApproved");
      throw e;
    }
  }
  createRadiology(data: Parameters<LabRepository["createRadiology"]>[0], actorId: string) {
    return this.db.radiologyOrder.create({ data: { ...data, createdBy: actorId }, select: { id: true } });
  }
  async findRadiology(id: string) {
    const r = await this.db.radiologyOrder.findUnique({ where: { id }, include: { files: true } });
    return r ? toRad(r) : null;
  }
  async listRadiology(limit: number) {
    return (await this.db.radiologyOrder.findMany({ orderBy: { createdAt: "desc" }, take: limit, include: { files: true } })).map(toRad);
  }
  async addRadiologyFile(data: Parameters<LabRepository["addRadiologyFile"]>[0], actorId: string) {
    await this.db.radiologyFile.create({ data: { ...data, createdBy: actorId } });
  }
  async updateRadiology(id: string, expectedVersion: number, patch: Parameters<LabRepository["updateRadiology"]>[2]) {
    const res = await this.db.radiologyOrder.updateMany({ where: { id, version: expectedVersion }, data: { ...patch, version: { increment: 1 } } });
    if (res.count === 0) throw new StaleVersionError();
  }
}
