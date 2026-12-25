import type { TenantDbOrTx } from "@/shared/db/tenant";

export interface VideoRoomRow { id: string; appointmentId: string; provider: string; roomName: string; doctorUrl: string; patientUrl: string; expiresAt: Date }

export interface VideoRepository {
  findByAppointment(appointmentId: string): Promise<VideoRoomRow | null>;
  findByRoomName(roomName: string): Promise<VideoRoomRow | null>;
  create(data: Omit<VideoRoomRow, "id">, actorId: string): Promise<VideoRoomRow>;
}

const select = { id: true, appointmentId: true, provider: true, roomName: true, doctorUrl: true, patientUrl: true, expiresAt: true } as const;

export class PrismaVideoRepository implements VideoRepository {
  constructor(private readonly db: TenantDbOrTx) {}
  findByAppointment(appointmentId: string) {
    return this.db.videoRoom.findUnique({ where: { appointmentId }, select });
  }
  findByRoomName(roomName: string) {
    return this.db.videoRoom.findUnique({ where: { roomName }, select });
  }
  create(data: Omit<VideoRoomRow, "id">, actorId: string) {
    return this.db.videoRoom.create({ data: { ...data, createdBy: actorId }, select });
  }
}
