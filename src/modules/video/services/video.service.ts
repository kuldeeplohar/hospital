import type { AppointmentRepository } from "@/modules/appointments/repositories/appointment.repository";
import type { Actor } from "@/modules/core/domain/types";
import type { CoreRepositories } from "@/modules/core/repositories/core.repository";
import type { SettingsService } from "@/modules/core/services/settings.service";
import type { PatientRepository } from "@/modules/patients/repositories/patient.repository";
import type { ScheduleService } from "@/modules/schedule/services/schedule.service";
import type { MessagingService } from "@/modules/whatsapp/services/messaging.service";
import type { VideoProvider } from "@/integrations/video/provider";
import { formatIstDateTime } from "@/shared/dates";
import { BlockedError, NotFoundError } from "@/shared/errors";
import type { UnitOfWork } from "@/shared/uow";
import type { VideoRepository } from "../repositories/video.repository";

type Repos = Pick<CoreRepositories, "audit"> & { video: VideoRepository; appointments: Pick<AppointmentRepository, "findById">; patients: Pick<PatientRepository, "findById"> };

/** Video consultation rooms for booked appointments, through a provider interface. */
export class VideoService {
  constructor(
    private readonly repos: Repos,
    private readonly uow: UnitOfWork<Repos & Record<string, unknown>>,
    private readonly provider: VideoProvider | null,
    private readonly messaging: MessagingService,
    private readonly schedule: ScheduleService,
    private readonly settings: SettingsService,
  ) {}

  enabled() {
    return this.provider !== null;
  }
  room(appointmentId: string) {
    return this.repos.video.findByAppointment(appointmentId);
  }
  roomByName(name: string) {
    return this.repos.video.findByRoomName(name);
  }

  /** Creates the room once (repeat calls return it) and sends the patient link on WhatsApp. */
  async start(actor: Actor, appointmentId: string) {
    if (!this.provider) throw new BlockedError("VIDEO_NOT_CONFIGURED", "v.video.notConfigured");
    const existing = await this.repos.video.findByAppointment(appointmentId);
    if (existing) return existing;
    const appt = await this.repos.appointments.findById(appointmentId);
    if (!appt) throw new NotFoundError("appointment");
    if (!["BOOKED", "CONFIRMED", "CHECKED_IN", "IN_CONSULTATION"].includes(appt.status)) throw new BlockedError("APPOINTMENT_NOT_ACTIVE", "v.video.notActive");
    if (!appt.patientId) throw new BlockedError("APPOINTMENT_NOT_ACTIVE", "v.video.notActive");
    const room = await this.provider.createRoom({ appointmentId, startsAt: appt.startAt, endsAt: appt.endAt });
    const patient = await this.repos.patients.findById(appt.patientId);
    const doctor = await this.schedule.getDoctor(appt.doctorId);
    const profile = await this.settings.get("clinic.profile");
    return this.uow.run(async (r) => {
      const row = await r.video.create({ appointmentId, provider: this.provider!.name, ...room }, actor.id);
      if (patient?.phone) {
        await this.messaging.enqueueTemplate(r, {
          branchId: actor.branchId, kind: "video-link", toPhone: patient.phone, patientId: patient.id, template: "video_link", language: "en",
          variables: [profile.displayName, doctor.name, formatIstDateTime(appt.startAt), room.patientUrl], dedupeKey: `video:${appointmentId}`,
        });
      }
      await r.audit.append(actor, { action: "video.start", entity: "Appointment", entityId: appointmentId, after: { provider: this.provider!.name } });
      return row;
    });
  }
}
