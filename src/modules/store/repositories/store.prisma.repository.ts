import type { Prisma } from "@/generated/tenant/client";
import { dateToDb, dbToDate } from "@/shared/dates";
import type { TenantDbOrTx } from "@/shared/db/tenant";
import { BlockedError, StaleVersionError, isUniqueViolation } from "@/shared/errors";
import type { BloodUnitRow, DietRow, EquipmentRow, StoreRepository, TripRow } from "./store.repository";

const toUnit = (r: Prisma.BloodUnitGetPayload<object>): BloodUnitRow => ({
  id: r.id, unitNumber: r.unitNumber, bloodGroup: r.bloodGroup, component: r.component, volumeMl: r.volumeMl, source: r.source, collectedOn: dbToDate(r.collectedOn),
  expiresOn: dbToDate(r.expiresOn), status: r.status, patientId: r.patientId, crossmatch: r.crossmatch, issuedAt: r.issuedAt, discardReason: r.discardReason, version: r.version,
});
const toTrip = (r: Prisma.AmbulanceTripGetPayload<object>): TripRow => ({
  id: r.id, number: r.number, ambulanceId: r.ambulanceId, patientId: r.patientId, callerName: r.callerName, callerPhone: r.callerPhone, pickup: r.pickup, dropAt: r.dropAt,
  driverName: r.driverName, status: r.status, dispatchedAt: r.dispatchedAt, completedAt: r.completedAt, distanceKm: r.distanceKm === null ? null : Number(r.distanceKm),
  chargePaise: r.chargePaise, version: r.version,
});
const toDiet = (r: Prisma.DietOrderGetPayload<object>): DietRow => ({ id: r.id, admissionId: r.admissionId, dietType: r.dietType, notes: r.notes, startAt: r.startAt, endAt: r.endAt });
const toEq = (r: Prisma.EquipmentGetPayload<object>): EquipmentRow => ({
  id: r.id, assetTag: r.assetTag, name: r.name, location: r.location, serviceIntervalDays: r.serviceIntervalDays, lastServiceOn: r.lastServiceOn ? dbToDate(r.lastServiceOn) : null,
  nextServiceOn: dbToDate(r.nextServiceOn), status: r.status, active: r.active, version: r.version,
});

export class PrismaStoreRepository implements StoreRepository {
  constructor(private readonly db: TenantDbOrTx) {}

  async bloodStock() {
    return (await this.db.bloodUnit.findMany({ where: { status: { in: ["AVAILABLE", "RESERVED"] } }, orderBy: [{ expiresOn: "asc" }] })).map(toUnit);
  }
  async findBloodUnit(id: string) {
    const r = await this.db.bloodUnit.findUnique({ where: { id } });
    return r ? toUnit(r) : null;
  }
  async addBloodUnit(data: Parameters<StoreRepository["addBloodUnit"]>[0], actorId: string) {
    try {
      return toUnit(await this.db.bloodUnit.create({ data: { ...data, collectedOn: dateToDb(data.collectedOn), expiresOn: dateToDb(data.expiresOn), createdBy: actorId } }));
    } catch (e) {
      if (isUniqueViolation(e)) throw new BlockedError("BLOOD_UNIT_EXISTS", "v.store.unitExists", "unitNumber");
      throw e;
    }
  }
  async updateBloodUnit(id: string, expectedVersion: number, data: Parameters<StoreRepository["updateBloodUnit"]>[2]) {
    const r = await this.db.bloodUnit.updateMany({ where: { id, version: expectedVersion }, data: { ...data, version: { increment: 1 } } });
    if (r.count === 0) throw new StaleVersionError();
    return toUnit((await this.db.bloodUnit.findUnique({ where: { id } }))!);
  }
  async issuedToPatients(patientIds: string[]) {
    return (await this.db.bloodUnit.findMany({ where: { patientId: { in: patientIds }, status: "ISSUED" }, orderBy: { issuedAt: "desc" } })).map(toUnit);
  }

  async ambulances() {
    return this.db.ambulance.findMany({ orderBy: { regNumber: "asc" }, select: { id: true, regNumber: true, kind: true, active: true } });
  }
  async addAmbulance(data: { regNumber: string; kind: string }, actorId: string) {
    try {
      return await this.db.ambulance.create({ data: { ...data, createdBy: actorId }, select: { id: true } });
    } catch (e) {
      if (isUniqueViolation(e)) throw new BlockedError("AMBULANCE_EXISTS", "v.store.ambulanceExists", "regNumber");
      throw e;
    }
  }
  async findAmbulance(id: string) {
    return this.db.ambulance.findUnique({ where: { id }, select: { id: true, regNumber: true, kind: true, active: true } });
  }
  async createTrip(data: Parameters<StoreRepository["createTrip"]>[0], actorId: string) {
    try {
      return toTrip(await this.db.ambulanceTrip.create({ data: { ...data, createdBy: actorId } }));
    } catch (e) {
      if (isUniqueViolation(e)) throw new BlockedError("AMBULANCE_BUSY", "v.store.ambulanceBusy", "ambulanceId");
      throw e;
    }
  }
  async findTrip(id: string) {
    const r = await this.db.ambulanceTrip.findUnique({ where: { id } });
    return r ? toTrip(r) : null;
  }
  async trips(limit: number) {
    return (await this.db.ambulanceTrip.findMany({ orderBy: { dispatchedAt: "desc" }, take: limit })).map(toTrip);
  }
  async updateTrip(id: string, expectedVersion: number, data: Parameters<StoreRepository["updateTrip"]>[2]) {
    const r = await this.db.ambulanceTrip.updateMany({ where: { id, version: expectedVersion }, data: { ...data, version: { increment: 1 } } });
    if (r.count === 0) throw new StaleVersionError();
    return toTrip((await this.db.ambulanceTrip.findUnique({ where: { id } }))!);
  }

  async activeDiet(admissionIds: string[]) {
    if (!admissionIds.length) return [];
    return (await this.db.dietOrder.findMany({ where: { admissionId: { in: admissionIds }, endAt: null } })).map(toDiet);
  }
  async dietHistory(admissionId: string) {
    return (await this.db.dietOrder.findMany({ where: { admissionId }, orderBy: { startAt: "desc" } })).map(toDiet);
  }
  async replaceDiet(data: { admissionId: string; dietType: string; notes: string | null; at: Date }, actorId: string) {
    await this.db.dietOrder.updateMany({ where: { admissionId: data.admissionId, endAt: null }, data: { endAt: data.at } });
    try {
      return toDiet(await this.db.dietOrder.create({ data: { admissionId: data.admissionId, dietType: data.dietType, notes: data.notes, startAt: data.at, orderedBy: actorId } }));
    } catch (e) {
      if (isUniqueViolation(e)) throw new StaleVersionError();
      throw e;
    }
  }
  async endDiet(admissionId: string, at: Date) {
    await this.db.dietOrder.updateMany({ where: { admissionId, endAt: null }, data: { endAt: at } });
  }

  async equipment() {
    return (await this.db.equipment.findMany({ orderBy: [{ nextServiceOn: "asc" }] })).map(toEq);
  }
  async findEquipment(id: string) {
    const r = await this.db.equipment.findUnique({ where: { id } });
    return r ? toEq(r) : null;
  }
  async addEquipment(data: Parameters<StoreRepository["addEquipment"]>[0], actorId: string) {
    try {
      return toEq(await this.db.equipment.create({ data: { ...data, lastServiceOn: data.lastServiceOn ? dateToDb(data.lastServiceOn) : null, nextServiceOn: dateToDb(data.nextServiceOn), createdBy: actorId } }));
    } catch (e) {
      if (isUniqueViolation(e)) throw new BlockedError("ASSET_EXISTS", "v.store.assetExists", "assetTag");
      throw e;
    }
  }
  async updateEquipment(id: string, expectedVersion: number | null, data: Parameters<StoreRepository["updateEquipment"]>[2]) {
    const mapped = { ...data, lastServiceOn: data.lastServiceOn ? dateToDb(data.lastServiceOn) : undefined, nextServiceOn: data.nextServiceOn ? dateToDb(data.nextServiceOn) : undefined };
    const r = await this.db.equipment.updateMany({ where: { id, ...(expectedVersion === null ? {} : { version: expectedVersion }) }, data: { ...mapped, version: { increment: 1 } } });
    if (r.count === 0) throw new StaleVersionError();
    return toEq((await this.db.equipment.findUnique({ where: { id } }))!);
  }
  async addServiceLog(data: { equipmentId: string; servicedOn: string; vendor: string | null; notes: string | null; costPaise: number }, actorId: string) {
    await this.db.equipmentServiceLog.create({ data: { ...data, servicedOn: dateToDb(data.servicedOn as never), createdBy: actorId } });
  }
  async serviceLogs(equipmentId: string) {
    return (await this.db.equipmentServiceLog.findMany({ where: { equipmentId }, orderBy: { servicedOn: "desc" } })).map((l) => ({ id: l.id, servicedOn: dbToDate(l.servicedOn), vendor: l.vendor, notes: l.notes, costPaise: l.costPaise, createdAt: l.createdAt }));
  }
}
