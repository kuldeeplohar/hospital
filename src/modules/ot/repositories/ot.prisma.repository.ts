import type { Prisma } from "@/generated/tenant/client";
import type { TenantDbOrTx } from "@/shared/db/tenant";
import { BlockedError, StaleVersionError, isExclusionViolation, isUniqueViolation } from "@/shared/errors";
import type { OtRepository, SurgeryRow, SurgeryUpdate } from "./ot.repository";

type Row = Prisma.SurgeryGetPayload<{ include: { consumables: true } }>;
const toSurgery = (r: Row): SurgeryRow => ({
  id: r.id, number: r.number, patientId: r.patientId, encounterId: r.encounterId, roomId: r.roomId, surgeonId: r.surgeonId, anaesthetistId: r.anaesthetistId,
  procedure: r.procedure, anaesthesiaType: r.anaesthesiaType, emergency: r.emergency, scheduledStart: r.scheduledStart, scheduledEnd: r.scheduledEnd, status: r.status,
  chargePaise: r.chargePaise, consentAt: r.consentAt, consentBy: r.consentBy, consentRelation: r.consentRelation, consentWitness: r.consentWitness,
  consentTextVersion: r.consentTextVersion, checklist: r.checklist, overrideReason: r.overrideReason, startedAt: r.startedAt, endedAt: r.endedAt,
  operativeNote: r.operativeNote, noteSignedAt: r.noteSignedAt, cancelReason: r.cancelReason, version: r.version,
  consumables: r.consumables.map((c) => ({ id: c.id, itemName: c.itemName, quantity: c.quantity, unitPricePaise: c.unitPricePaise, createdAt: c.createdAt })),
});

/** Which exclusion constraint fired, from the driver's error text. */
function busyError(e: unknown): BlockedError | null {
  if (!isExclusionViolation(e)) return null;
  const text = `${(e as Error)?.message ?? ""} ${JSON.stringify(e) ?? ""}`;
  if (text.includes("surgery_room_free")) return new BlockedError("OT_ROOM_BUSY", "v.ot.roomBusy", "roomId");
  if (text.includes("surgery_surgeon_free")) return new BlockedError("OT_SURGEON_BUSY", "v.ot.surgeonBusy", "surgeonId");
  if (text.includes("surgery_anaesthetist_free")) return new BlockedError("OT_ANAESTHETIST_BUSY", "v.ot.anaesthetistBusy", "anaesthetistId");
  return new BlockedError("OT_BUSY", "v.ot.roomBusy", "roomId");
}

export class PrismaOtRepository implements OtRepository {
  constructor(private readonly db: TenantDbOrTx) {}

  async rooms() {
    return (await this.db.otRoom.findMany({ orderBy: { name: "asc" } })).map((r) => ({ id: r.id, name: r.name, active: r.active }));
  }
  async createRoom(data: { branchId: string; name: string }, actorId: string) {
    try {
      return await this.db.otRoom.create({ data: { ...data, createdBy: actorId }, select: { id: true } });
    } catch (e) {
      if (isUniqueViolation(e)) throw new BlockedError("OT_ROOM_EXISTS", "v.ot.roomExists", "name");
      throw e;
    }
  }
  async findRoom(id: string) {
    const r = await this.db.otRoom.findUnique({ where: { id } });
    return r ? { id: r.id, name: r.name, active: r.active } : null;
  }
  async createSurgery(data: Parameters<OtRepository["createSurgery"]>[0], actorId: string) {
    try {
      return toSurgery(await this.db.surgery.create({ data: { ...data, createdBy: actorId }, include: { consumables: true } }));
    } catch (e) {
      throw busyError(e) ?? e;
    }
  }
  async findSurgery(id: string) {
    const r = await this.db.surgery.findUnique({ where: { id }, include: { consumables: { orderBy: { createdAt: "asc" } } } });
    return r ? toSurgery(r) : null;
  }
  async between(from: Date, to: Date) {
    return (await this.db.surgery.findMany({ where: { scheduledStart: { lt: to }, scheduledEnd: { gt: from } }, include: { consumables: true }, orderBy: { scheduledStart: "asc" } })).map(toSurgery);
  }
  async forPatients(patientIds: string[]) {
    return (await this.db.surgery.findMany({ where: { patientId: { in: patientIds } }, include: { consumables: true }, orderBy: { scheduledStart: "desc" }, take: 50 })).map(toSurgery);
  }
  async updateSurgery(id: string, expectedVersion: number, data: SurgeryUpdate) {
    try {
      const r = await this.db.surgery.updateMany({ where: { id, version: expectedVersion }, data: { ...data, checklist: data.checklist as Prisma.InputJsonValue | undefined, version: { increment: 1 } } });
      if (r.count === 0) throw new StaleVersionError();
    } catch (e) {
      throw busyError(e) ?? e;
    }
    return (await this.findSurgery(id))!;
  }
  async addConsumable(data: { surgeryId: string; itemName: string; quantity: number; unitPricePaise: number; chargeId: string }, actorId: string) {
    await this.db.surgeryConsumable.create({ data: { ...data, createdBy: actorId } });
  }
}
