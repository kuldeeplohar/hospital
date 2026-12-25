/**
 * Video consultation provider. The app only needs a private room with one
 * link for the doctor and one for the patient; how the provider makes rooms
 * stays behind this interface.
 */
export interface VideoRoom {
  roomName: string;
  doctorUrl: string;
  patientUrl: string;
  expiresAt: Date;
}

export interface VideoProvider {
  readonly name: string;
  createRoom(input: { appointmentId: string; startsAt: Date; endsAt: Date }): Promise<VideoRoom>;
}
