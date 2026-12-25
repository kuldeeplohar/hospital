import type { TenantDbOrTx } from "@/shared/db/tenant";
import type { Prisma } from "@/generated/tenant/client";
import { toJson } from "@/modules/core/repositories/core.prisma.repository";
import { dateToDb, dbToDate } from "@/shared/dates";
import { StaleVersionError } from "@/shared/errors";
import { searchKey } from "@/shared/validation/normalize";
import type { Allergy, Patient, PatientListItem, PatientWithAllergies } from "../domain/types";
import type { NewPatient, PatientPatch, PatientRepository } from "./patient.repository";

type Row = Prisma.PatientGetPayload<object>;

function toPatient(r: Row): Patient {
  return {
    id: r.id, branchId: r.branchId, uhid: r.uhid, name: r.name, gender: r.gender, dob: r.dob ? dbToDate(r.dob) : null,
    dobEstimated: r.dobEstimated, phone: r.phone, phoneMissingReason: r.phoneMissingReason, email: r.email, address: r.address,
    city: r.city, pincode: r.pincode, bloodGroup: r.bloodGroup, abhaNumber: r.abhaNumber, guardianName: r.guardianName,
    guardianRelation: r.guardianRelation, familyGroupId: r.familyGroupId, familyRelation: r.familyRelation, photoKey: r.photoKey,
    isUnknown: r.isUnknown, notes: r.notes, mergedIntoId: r.mergedIntoId, active: r.active, version: r.version, createdAt: r.createdAt,
  };
}

const listSelect = { id: true, uhid: true, name: true, gender: true, dob: true, dobEstimated: true, phone: true, isUnknown: true, mergedIntoId: true } as const;
function toListItem(r: { id: string; uhid: string; name: string; gender: Row["gender"]; dob: Date | null; dobEstimated: boolean; phone: string | null; isUnknown: boolean; mergedIntoId: string | null }): PatientListItem {
  return { ...r, dob: r.dob ? dbToDate(r.dob) : null };
}

function toAllergy(a: { id: string; allergen: string; reaction: string | null; severity: Allergy["severity"]; active: boolean }): Allergy {
  return { id: a.id, allergen: a.allergen, reaction: a.reaction, severity: a.severity, active: a.active };
}

export class PrismaPatientRepository implements PatientRepository {
  constructor(private readonly db: TenantDbOrTx) {}

  async create(data: NewPatient, actorId: string) {
    const row = await this.db.patient.create({
      data: { ...data, dob: data.dob ? dateToDb(data.dob) : null, nameSearch: searchKey(data.name), createdBy: actorId },
    });
    return toPatient(row);
  }

  async update(id: string, expectedVersion: number, patch: PatientPatch) {
    const { dob, name, ...rest } = patch;
    const res = await this.db.patient.updateMany({
      where: { id, version: expectedVersion },
      data: {
        ...rest,
        ...(name !== undefined ? { name, nameSearch: searchKey(name) } : {}),
        ...(dob !== undefined ? { dob: dob ? dateToDb(dob) : null } : {}),
        version: { increment: 1 },
      },
    });
    if (res.count === 0) throw new StaleVersionError();
    return toPatient(await this.db.patient.findUniqueOrThrow({ where: { id } }));
  }

  async findById(id: string): Promise<PatientWithAllergies | null> {
    const row = await this.db.patient.findUnique({ where: { id }, include: { allergies: { where: { active: true }, orderBy: { createdAt: "asc" } } } });
    if (!row) return null;
    return { ...toPatient(row), allergies: row.allergies.map(toAllergy) };
  }

  async findManyByIds(ids: string[]) {
    if (!ids.length) return [];
    const rows = await this.db.patient.findMany({ where: { id: { in: ids } }, select: listSelect });
    return rows.map(toListItem);
  }

  async search({ q, cursor, limit }: { q?: string; cursor?: string; limit: number }) {
    const term = q ? searchKey(q) : "";
    const digits = term.replace(/\D/g, "");
    let where: Prisma.PatientWhereInput = { mergedIntoId: null };
    if (term) {
      const or: Prisma.PatientWhereInput[] = [{ uhid: { equals: q!.toUpperCase().trim() } }, { nameSearch: { contains: term } }];
      if (digits.length >= 4) or.push({ phone: { contains: digits.slice(-10) } });
      where = { ...where, OR: or };
    }
    const rows = await this.db.patient.findMany({
      where,
      select: listSelect,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, limit);
    return { items: page.map(toListItem), nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null };
  }

  async findByPhone(phone: string) {
    const rows = await this.db.patient.findMany({ where: { phone, mergedIntoId: null }, select: listSelect, take: 50 });
    return rows.map(toListItem);
  }

  async family(familyGroupId: string) {
    const rows = await this.db.patient.findMany({ where: { familyGroupId, mergedIntoId: null }, select: listSelect, take: 50 });
    return rows.map(toListItem);
  }

  async addAllergy(patientId: string, branchId: string, data: { allergen: string; reaction: string | null; severity: Allergy["severity"] }, actorId: string) {
    return toAllergy(await this.db.patientAllergy.create({ data: { patientId, branchId, ...data, createdBy: actorId } }));
  }

  async deactivateAllergy(patientId: string, allergyId: string) {
    await this.db.patientAllergy.updateMany({ where: { id: allergyId, patientId }, data: { active: false } });
  }

  async activeAllergies(patientId: string) {
    const ids = await this.mergedIds(patientId);
    const rows = await this.db.patientAllergy.findMany({ where: { patientId: { in: ids }, active: true } });
    return rows.map(toAllergy);
  }

  async markMerged(sourceId: string, targetId: string, sourceVersion: number) {
    const res = await this.db.patient.updateMany({
      where: { id: sourceId, version: sourceVersion, mergedIntoId: null },
      data: { mergedIntoId: targetId, active: false, version: { increment: 1 } },
    });
    if (res.count === 0) throw new StaleVersionError();
  }

  async recordMerge(data: { branchId: string; sourceId: string; targetId: string; reason: string; snapshot: unknown }, actorId: string) {
    await this.db.patientMerge.create({ data: { ...data, snapshot: toJson(data.snapshot) ?? {}, createdBy: actorId } });
  }

  async mergedIds(targetId: string): Promise<string[]> {
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      WITH RECURSIVE m(id) AS (
        SELECT ${targetId}::uuid
        UNION SELECT p.id FROM "Patient" p JOIN m ON p."mergedIntoId" = m.id
      ) SELECT id::text FROM m`;
    return rows.map((r) => r.id);
  }

  async addDocument(data: { branchId: string; patientId: string; kind: string; fileKey: string; fileName: string; mimeType: string; sizeBytes: number }, actorId: string) {
    const row = await this.db.patientDocument.create({ data: { ...data, createdBy: actorId }, select: { id: true } });
    return row;
  }

  async documents(patientIds: string[]) {
    return this.db.patientDocument.findMany({
      where: { patientId: { in: patientIds } },
      select: { id: true, kind: true, fileName: true, mimeType: true, sizeBytes: true, fileKey: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
  }

  async createDataRequest(data: { branchId: string; patientId: string; kind: string; details: string | null }, actorId: string) {
    return this.db.dataRequest.create({ data: { ...data, createdBy: actorId }, select: { id: true } });
  }

  async listDataRequests(status?: string) {
    return this.db.dataRequest.findMany({ where: status ? { status } : {}, orderBy: { createdAt: "desc" }, take: 100, select: { id: true, patientId: true, kind: true, status: true, details: true, resolution: true, createdAt: true } });
  }

  async resolveDataRequest(id: string, status: string, resolution: string) {
    const r = await this.db.dataRequest.updateMany({ where: { id, status: "OPEN" }, data: { status, resolution } });
    return r.count === 1;
  }

  async findDocument(id: string) {
    return this.db.patientDocument.findUnique({ where: { id }, select: { id: true, patientId: true, fileKey: true, fileName: true } });
  }
}
