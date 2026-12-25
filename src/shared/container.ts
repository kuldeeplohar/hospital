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
  };
}

export interface ContainerPorts {
  staffIdentity?: StaffIdentityPort;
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
  };
}

export type TenantContainer = ReturnType<typeof createTenantContainer>;
