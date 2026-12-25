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
import { PrismaUnitOfWork } from "@/shared/db/uow.prisma";
import type { TenantDb, TenantDbOrTx } from "@/shared/db/tenant";

export interface TenantRepositories extends CoreRepositories {
  staff: StaffRepository;
  roles: RoleRepository;
}

export function createTenantRepositories(db: TenantDbOrTx): TenantRepositories {
  return {
    ...createCoreRepositories(db),
    staff: new PrismaStaffRepository(db),
    roles: new PrismaRoleRepository(db),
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
  return {
    repos,
    uow,
    settings,
    setup: new TenantSetupService(uow),
    exports: new ExportService(new PrismaExportRepository(db)),
    staff: new StaffService(repos, uow, staffIdentity),
  };
}

export type TenantContainer = ReturnType<typeof createTenantContainer>;
