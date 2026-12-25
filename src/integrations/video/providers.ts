import { randomToken } from "@/shared/crypto";
import type { VideoProvider, VideoRoom } from "./provider";

/** Room names are long random tokens: knowing one appointment does not reveal another. */
const roomName = () => `setu-${randomToken(18).replace(/[^A-Za-z0-9]/g, "")}`;
const expiry = (endsAt: Date) => new Date(endsAt.getTime() + 2 * 60 * 60_000);

/** Development and tests: links point to a local placeholder page; nothing leaves the server. */
export class MockVideoProvider implements VideoProvider {
  readonly name = "mock";
  constructor(private readonly appUrl: string) {}
  async createRoom(input: { appointmentId: string; startsAt: Date; endsAt: Date }): Promise<VideoRoom> {
    const name = roomName();
    const url = `${this.appUrl.replace(/\/$/, "")}/video/${name}`;
    return { roomName: name, doctorUrl: `${url}?role=doctor`, patientUrl: url, expiresAt: expiry(input.endsAt) };
  }
}

/**
 * A self-hosted Jitsi Meet server: a room is opened by visiting
 * <base>/<room name>. Use your own server (not a public one) for patient
 * privacy, and protect it with the server's own authentication if needed.
 */
export class JitsiVideoProvider implements VideoProvider {
  readonly name = "jitsi";
  constructor(private readonly baseUrl: string) {
    if (!/^https:\/\//.test(baseUrl)) throw new Error("VIDEO_JITSI_BASE_URL must be an https URL");
  }
  async createRoom(input: { appointmentId: string; startsAt: Date; endsAt: Date }): Promise<VideoRoom> {
    const name = roomName();
    const url = `${this.baseUrl.replace(/\/$/, "")}/${name}`;
    return { roomName: name, doctorUrl: url, patientUrl: url, expiresAt: expiry(input.endsAt) };
  }
}
