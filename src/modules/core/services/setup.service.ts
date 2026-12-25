import { DEFAULT_ROLES } from "@/modules/registry";
import type { RoleRepository, StaffRepository } from "@/modules/auth/repositories/staff.repository";
import type { UnitOfWork } from "@/shared/uow";
import { settingDefaults } from "../domain/settings";
import { systemActor } from "../domain/types";
import type { CoreRepositories } from "../repositories/core.repository";

type Repos = CoreRepositories & { roles: RoleRepository; staff: StaffRepository };

/**
 * Seeds a new client database: one default branch and department, the
 * default roles and default settings. Safe to run again (idempotent).
 */
export class TenantSetupService {
  constructor(private readonly uow: UnitOfWork<Repos>) {}

  async seedDefaults(input: { clinicName: string; owner?: { userId: string; name: string; email: string } }): Promise<{ branchId: string }> {
    return this.uow.run(async (r) => {
      const branches = await r.branches.list();
      let branch = branches.find((b) => b.isDefault);
      if (!branch) {
        branch = await r.branches.create(
          { code: "MAIN", name: input.clinicName, address: null, phone: null, gstin: null, stateCode: null, isDefault: true, active: true },
          "system:setup",
        );
        await r.branches.createDepartment({ branchId: branch.id, name: "General", isDefault: true }, "system:setup");
      }
      const actor = systemActor("setup", branch.id);
      const existingRoles = await r.roles.list();
      for (const role of DEFAULT_ROLES) {
        if (!existingRoles.some((x) => x.key === role.key)) {
          await r.roles.create({ key: role.key, name: role.name, permissions: [...role.permissions], isSystem: true });
        }
      }
      const current = await r.settings.all();
      for (const [key, value] of Object.entries(settingDefaults)) {
        if (!(key in current)) await r.settings.set(key, key === "clinic.profile" ? { ...value, displayName: input.clinicName } : value, actor.id);
      }
      if (input.owner) {
        const existing = await r.staff.findByUserId(input.owner.userId);
        if (!existing) {
          const ownerRole = (await r.roles.findByKeys(["owner"]))[0]!;
          const staff = await r.staff.create(
            { userId: input.owner.userId, name: input.owner.name, email: input.owner.email, phone: null, branchId: branch.id, departmentId: null, roleIds: [ownerRole.id] },
            actor.id,
          );
          await r.audit.append(actor, { action: "staff.create", entity: "Staff", entityId: staff.id, after: { name: staff.name, roles: ["owner"] } });
        }
      }
      await r.audit.append(actor, { action: "tenant.seed", entity: "Tenant", after: { clinicName: input.clinicName } });
      return { branchId: branch.id };
    });
  }
}
