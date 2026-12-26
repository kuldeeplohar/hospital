/**
 * Composition root: the only place where Prisma repositories are wired to
 * services. Everything else depends on repository interfaces.
 */
import { createCoreRepositories } from "@/modules/core/repositories/core.prisma.repository";
import type { CoreRepositories } from "@/modules/core/repositories/core.repository";
import { PrismaExportRepository } from "@/modules/core/repositories/export.prisma.repository";
import { ExportService } from "@/modules/core/services/export.service";
import { SettingsService } from "@/modules/core/services/settings.service";
import { TenantSetupService } from "@/modules/core/services/setup.service";
import { PrismaRoleRepository, PrismaStaffRepository } from "@/modules/auth/repositories/staff.prisma.repository";
import type { RoleRepository, StaffRepository } from "@/modules/auth/repositories/staff.repository";
import { StaffService, type StaffIdentityPort } from "@/modules/auth/services/staff.service";
import { PrismaPatientRepository } from "@/modules/patients/repositories/patient.prisma.repository";
import type { PatientRepository } from "@/modules/patients/repositories/patient.repository";
import { PatientService } from "@/modules/patients/services/patient.service";
import { PrismaScheduleRepository } from "@/modules/schedule/repositories/schedule.prisma.repository";
import type { ScheduleRepository } from "@/modules/schedule/repositories/schedule.repository";
import { ScheduleService } from "@/modules/schedule/services/schedule.service";
import { PrismaAppointmentRepository } from "@/modules/appointments/repositories/appointment.prisma.repository";
import type { AppointmentRepository } from "@/modules/appointments/repositories/appointment.repository";
import { AppointmentService } from "@/modules/appointments/services/appointment.service";
import { PrismaOpdRepository } from "@/modules/opd/repositories/opd.prisma.repository";
import type { OpdRepository } from "@/modules/opd/repositories/opd.repository";
import { OpdService } from "@/modules/opd/services/opd.service";
import { PrismaPrescriptionRepository } from "@/modules/prescriptions/repositories/prescription.prisma.repository";
import type { PrescriptionRepository } from "@/modules/prescriptions/repositories/prescription.repository";
import { PrescriptionService } from "@/modules/prescriptions/services/prescription.service";
import { PrismaBillingRepository } from "@/modules/billing/repositories/billing.prisma.repository";
import type { BillingRepository } from "@/modules/billing/repositories/billing.repository";
import { BillingService } from "@/modules/billing/services/billing.service";
import { PrismaWhatsAppRepository } from "@/modules/whatsapp/repositories/whatsapp.prisma.repository";
import type { WhatsAppRepository } from "@/modules/whatsapp/repositories/whatsapp.repository";
import { MessagingService } from "@/modules/whatsapp/services/messaging.service";
import { CampaignService } from "@/modules/whatsapp/services/campaign.service";
import { PrismaCampaignRepository } from "@/modules/whatsapp/repositories/campaign.prisma.repository";
import type { CampaignRepository } from "@/modules/whatsapp/repositories/campaign.repository";
import { InboundService } from "@/modules/whatsapp/services/inbound.service";
import { DocLinkService } from "@/modules/whatsapp/services/doclink.service";
import { createNotifiers, type DocLinkPort } from "@/modules/whatsapp/services/notifiers";
import { defaultWhatsAppSettings, whatsappSettingsSchema, type WhatsAppSettings } from "@/modules/whatsapp/domain/types";
import { PrismaReportRepository } from "@/modules/reports/repositories/report.prisma.repository";
import { ReportService } from "@/modules/reports/services/report.service";
import { PrismaPharmacyRepository } from "@/modules/pharmacy/repositories/pharmacy.prisma.repository";
import type { PharmacyRepository } from "@/modules/pharmacy/repositories/pharmacy.repository";
import { PharmacyService } from "@/modules/pharmacy/services/pharmacy.service";
import { PrismaLabRepository } from "@/modules/lab/repositories/lab.prisma.repository";
import type { LabRepository } from "@/modules/lab/repositories/lab.repository";
import { LabService } from "@/modules/lab/services/lab.service";
import { RadiologyService } from "@/modules/lab/services/radiology.service";
import { PrismaHrRepository } from "@/modules/hr/repositories/hr.prisma.repository";
import type { HrRepository } from "@/modules/hr/repositories/hr.repository";
import { HrService } from "@/modules/hr/services/hr.service";
import { PrismaAccountsRepository } from "@/modules/accounts/repositories/accounts.prisma.repository";
import type { AccountsRepository } from "@/modules/accounts/repositories/accounts.repository";
import { AccountsService } from "@/modules/accounts/services/accounts.service";
import { PrismaLeadsRepository } from "@/modules/leads/repositories/leads.prisma.repository";
import type { LeadsRepository } from "@/modules/leads/repositories/leads.repository";
import { LeadsService } from "@/modules/leads/services/leads.service";
import { PrismaIpdRepository } from "@/modules/ipd/repositories/ipd.prisma.repository";
import type { IpdRepository } from "@/modules/ipd/repositories/ipd.repository";
import { IpdService } from "@/modules/ipd/services/ipd.service";
import { PrismaEmergencyRepository } from "@/modules/emergency/repositories/emergency.prisma.repository";
import type { EmergencyRepository } from "@/modules/emergency/repositories/emergency.repository";
import { EmergencyService } from "@/modules/emergency/services/emergency.service";
import { PrismaOtRepository } from "@/modules/ot/repositories/ot.prisma.repository";
import type { OtRepository } from "@/modules/ot/repositories/ot.repository";
import { OtService } from "@/modules/ot/services/ot.service";
import { PrismaInsuranceRepository } from "@/modules/insurance/repositories/insurance.prisma.repository";
import type { InsuranceRepository } from "@/modules/insurance/repositories/insurance.repository";
import { InsuranceService } from "@/modules/insurance/services/insurance.service";
import { PrismaStoreRepository } from "@/modules/store/repositories/store.prisma.repository";
import type { StoreRepository } from "@/modules/store/repositories/store.repository";
import { StoreService } from "@/modules/store/services/store.service";
import { PrismaPatientAppRepository } from "@/modules/patient-app/repositories/patient-app.prisma.repository";
import type { PatientAppRepository } from "@/modules/patient-app/repositories/patient-app.repository";
import { PatientAppService } from "@/modules/patient-app/services/patient-app.service";
import { PrismaVideoRepository, type VideoRepository } from "@/modules/video/repositories/video.repository";
import { VideoService } from "@/modules/video/services/video.service";
import { BranchService } from "@/modules/core/services/branch.service";
import type { VideoProvider } from "@/integrations/video/provider";
import { JitsiVideoProvider, MockVideoProvider } from "@/integrations/video/providers";
import { NotConfiguredAbdmGateway, type AbdmGateway } from "@/integrations/abdm/gateway";
import { PrismaUnitOfWork } from "@/shared/db/uow.prisma";
import type { TenantDb, TenantDbOrTx } from "@/shared/db/tenant";

export interface TenantRepositories extends CoreRepositories {
  staff: StaffRepository;
  roles: RoleRepository;
  patients: PatientRepository;
  schedule: ScheduleRepository;
  appointments: AppointmentRepository;
  opd: OpdRepository;
  prescriptions: PrescriptionRepository;
  billing: BillingRepository;
  whatsapp: WhatsAppRepository;
  campaigns: CampaignRepository;
  pharmacy: PharmacyRepository;
  lab: LabRepository;
  hr: HrRepository;
  accounts: AccountsRepository;
  leads: LeadsRepository;
  ipd: IpdRepository;
  emergency: EmergencyRepository;
  ot: OtRepository;
  insurance: InsuranceRepository;
  store: StoreRepository;
  patientApp: PatientAppRepository;
  video: VideoRepository;
}

export function createTenantRepositories(db: TenantDbOrTx): TenantRepositories {
  return {
    ...createCoreRepositories(db),
    staff: new PrismaStaffRepository(db),
    roles: new PrismaRoleRepository(db),
    patients: new PrismaPatientRepository(db),
    schedule: new PrismaScheduleRepository(db),
    appointments: new PrismaAppointmentRepository(db),
    opd: new PrismaOpdRepository(db),
    prescriptions: new PrismaPrescriptionRepository(db),
    billing: new PrismaBillingRepository(db),
    whatsapp: new PrismaWhatsAppRepository(db),
    campaigns: new PrismaCampaignRepository(db),
    pharmacy: new PrismaPharmacyRepository(db),
    lab: new PrismaLabRepository(db),
    hr: new PrismaHrRepository(db),
    accounts: new PrismaAccountsRepository(db),
    leads: new PrismaLeadsRepository(db),
    ipd: new PrismaIpdRepository(db),
    emergency: new PrismaEmergencyRepository(db),
    ot: new PrismaOtRepository(db),
    insurance: new PrismaInsuranceRepository(db),
    store: new PrismaStoreRepository(db),
    patientApp: new PrismaPatientAppRepository(db),
    video: new PrismaVideoRepository(db),
  };
}

export interface ContainerPorts {
  staffIdentity?: StaffIdentityPort;
  docLinks?: DocLinkPort;
  /** Key for hashing patient-app login codes (defaults to AUTH_SECRET). */
  patientAppSecret?: string;
  /** Video provider; defaults from VIDEO_PROVIDER. null turns video off. */
  videoProvider?: VideoProvider | null;
  /** ABDM gateway; only the not-configured adapter exists until official sandbox access is set up. */
  abdm?: AbdmGateway;
}

function videoFromEnv(): VideoProvider | null {
  const kind = process.env.VIDEO_PROVIDER ?? "";
  if (kind === "mock") return new MockVideoProvider(process.env.APP_URL ?? "http://localhost:3000");
  if (kind === "jitsi") return new JitsiVideoProvider(process.env.VIDEO_JITSI_BASE_URL ?? "");
  return null;
}

const missingPort = (name: string) => () => {
  throw new Error(`${name} port is not configured in this process`);
};

export function createTenantContainer(db: TenantDb, ports: ContainerPorts = {}) {
  const repos = createTenantRepositories(db);
  const uow = new PrismaUnitOfWork(db, createTenantRepositories);
  const staffIdentity: StaffIdentityPort = ports.staffIdentity ?? {
    ensureUser: missingPort("staffIdentity"),
    setMembership: missingPort("staffIdentity"),
  };
  const settings = new SettingsService(repos, uow);
  const schedule = new ScheduleService(repos, uow);
  const appointments = new AppointmentService(repos, uow as never, schedule);
  schedule.connectBookings({ bookingsBetween: (d, f, t) => appointments.bookingsBetween(d, f, t) });
  const opd = new OpdService(repos, uow as never, schedule, appointments, settings);
  const patients = new PatientService(repos, uow);
  const prescriptions = new PrescriptionService(repos, uow, opd, patients, schedule);
  const billing = new BillingService(repos, uow, settings);
  opd.connectCharges({ onEncounterOpened: (tx, enc, doctor, actor) => billing.consultationCharge(tx, enc, doctor, actor) });
  const whatsappSettings = async (): Promise<WhatsAppSettings> => {
    const row = await repos.settings.get<unknown>("whatsapp");
    const parsed = whatsappSettingsSchema.safeParse(row?.value);
    return parsed.success ? parsed.data : defaultWhatsAppSettings;
  };
  const messaging = new MessagingService(repos, uow, whatsappSettings);
  const inbound = new InboundService(repos, uow, messaging, patients, schedule, appointments, settings, whatsappSettings);
  const notifiers = createNotifiers({ messaging, patients, schedule, settings, links: ports.docLinks ?? null });
  appointments.connectNotifier(notifiers.appointment);
  prescriptions.connectNotifier(notifiers.prescription);
  billing.connectNotifier(notifiers.billing);
  const lab = new LabService(repos, uow as never, billing, opd, patients);
  const radiology = new RadiologyService(repos, uow as never, billing, opd);
  lab.connectDelivery({ deliver: (tx, i) => notifiers.report(tx, i) });
  radiology.connectDelivery({ deliver: (tx, i) => notifiers.report(tx, i) });
  const ipd = new IpdService(repos, uow as never, billing, opd, patients, lab);
  const insurance = new InsuranceService(repos, uow as never, billing, opd, patients);
  billing.connectInsurance({ outstandingByInvoice: (tx, ids) => insurance.outstandingByInvoice(tx, ids) });
  return {
    repos,
    uow,
    settings,
    setup: new TenantSetupService(uow),
    exports: new ExportService(new PrismaExportRepository(db)),
    staff: new StaffService(repos, uow, staffIdentity),
    patients,
    schedule,
    appointments,
    opd,
    prescriptions,
    billing,
    messaging,
    campaigns: new CampaignService(repos, uow),
    inbound,
    whatsappSettings,
    notifiers,
    docLinks: new DocLinkService(repos.whatsapp, patients),
    reports: new ReportService(new PrismaReportRepository(db)),
    pharmacy: new PharmacyService(repos, uow as never, billing, opd, prescriptions, patients),
    lab,
    radiology,
    hr: new HrService(repos, uow),
    accounts: new AccountsService(repos, uow),
    leads: new LeadsService(repos, uow, messaging, settings),
    ipd,
    emergency: new EmergencyService(repos, uow as never, opd, patients, ipd, settings),
    insurance,
    store: new StoreService(repos, uow as never, billing, opd, patients),
    branches: new BranchService(repos, uow as never),
    abdm: ports.abdm ?? new NotConfiguredAbdmGateway(),
    patientApp: new PatientAppService(repos, uow as never, messaging, settings, { secret: ports.patientAppSecret ?? process.env.AUTH_SECRET ?? "" }),
    video: new VideoService(repos, uow as never, ports.videoProvider !== undefined ? ports.videoProvider : videoFromEnv(), messaging, schedule, settings),
    ot: new OtService(repos, uow as never, billing, opd, patients, schedule, settings),
  };
}

export type TenantContainer = ReturnType<typeof createTenantContainer>;
