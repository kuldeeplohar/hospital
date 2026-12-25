import { ALL_PERMISSIONS, DEFAULT_ROLES } from "@/modules/registry";
import type { Actor } from "@/modules/core/domain/types";
import type { CoreRepositories } from "@/modules/core/repositories/core.repository";
import { BlockedError, NotFoundError, ValidationError } from "@/shared/errors";
import type { UnitOfWork } from "@/shared/uow";
import type { RoleRecord, StaffRecord } from "../domain/types";
import type { RoleRepository, StaffRepository } from "../repositories/staff.repository";
import type { CreateStaffInput, RoleInput, UpdateStaffInput } from "../schemas/staff.schemas";

/** Ports to the control database (identity + membership), wired in the composition root. */
export interface StaffIdentityPort {
  ensureUser(input: { email: string; name: string; password?: string }): Promise<{ userId: string; created: boolean }>;
  setMembership(userId: string, status: "ACTIVE" | "DISABLED", isOwner: boolean): Promise<void>;
}

type Repos = Pick<CoreRepositories, "audit" | "branches"> & { staff: StaffRepository; roles: RoleRepository };

export class StaffService {
  constructor(
    private readonly repos: Repos,
    private readonly uow: UnitOfWork<Repos>,
    private readonly identity: StaffIdentityPort,
  ) {}

  list(params: { q?: string; cursor?: string; limit: number }) {
    return this.repos.staff.list(params);
  }

  get(id: string) {
    return this.repos.staff.findById(id);
  }

  listRoles() {
    return this.repos.roles.list();
  }

  async create(actor: Actor, input: CreateStaffInput): Promise<StaffRecord> {
    const roles = await this.loadRoles(input.roleIds);
    this.assertCanGrant(actor, roles);
    const { userId } = await this.identity.ensureUser({ email: input.email, name: input.name, password: input.password });
    const existing = await this.repos.staff.findByUserId(userId);
    if (existing) throw new BlockedError("STAFF_EXISTS", "v.staff.exists", "email");
    await this.identity.setMembership(userId, "ACTIVE", roles.some((r) => r.key === "owner"));
    return this.uow.run(async (r) => {
      const branch = await r.branches.defaultBranch();
      const staff = await r.staff.create(
        { userId, name: input.name, email: input.email, phone: input.phone ?? null, branchId: branch.id, departmentId: input.departmentId ?? null, roleIds: input.roleIds },
        actor.id,
      );
      await r.audit.append(actor, { action: "staff.create", entity: "Staff", entityId: staff.id, after: { ...staff, email: undefined } });
      return staff;
    });
  }

  async update(actor: Actor, input: UpdateStaffInput): Promise<StaffRecord> {
    const roles = await this.loadRoles(input.roleIds);
    this.assertCanGrant(actor, roles);
    const updated = await this.uow.run(async (r) => {
      const before = await r.staff.findById(input.staffId);
      if (!before) throw new NotFoundError("staff");
      const removingOwner = before.roles.some((x) => x.key === "owner") && (!roles.some((x) => x.key === "owner") || !input.active);
      if (removingOwner) await this.assertAnotherOwner(r, before.id);
      if (before.id === actor.id && !input.active) throw new BlockedError("SELF_DEACTIVATE", "v.staff.selfDeactivate", "active");
      const after = await r.staff.update(input.staffId, input.version, { name: input.name, phone: input.phone ?? null, active: input.active });
      await r.staff.setRoles(input.staffId, input.roleIds);
      await r.audit.append(actor, {
        action: "staff.update", entity: "Staff", entityId: input.staffId,
        before: { name: before.name, active: before.active, roles: before.roles.map((x) => x.key) },
        after: { name: after.name, active: after.active, roles: roles.map((x) => x.key) },
        reason: input.reason ?? null,
      });
      return { ...after, roles: roles.map((x) => ({ id: x.id, key: x.key, name: x.name })) };
    });
    await this.identity.setMembership(updated.userId, input.active ? "ACTIVE" : "DISABLED", roles.some((r) => r.key === "owner"));
    return updated;
  }

  async saveRole(actor: Actor, input: RoleInput): Promise<RoleRecord> {
    const unknown = input.permissions.filter((p) => !(ALL_PERMISSIONS as string[]).includes(p));
    if (unknown.length) throw new ValidationError({ permissions: ["v.permissions.unknown"] });
    return this.uow.run(async (r) => {
      if (input.roleId) {
        const before = await r.roles.findById(input.roleId);
        if (!before) throw new NotFoundError("role");
        if (before.key === "owner") throw new BlockedError("OWNER_ROLE_LOCKED", "v.role.ownerLocked", "permissions");
        const after = await r.roles.update(input.roleId, input.version ?? -1, { name: input.name, permissions: input.permissions });
        await r.audit.append(actor, { action: "role.update", entity: "Role", entityId: after.id, before, after });
        return after;
      }
      const key = `custom-${input.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 30)}-${Date.now().toString(36)}`;
      const role = await r.roles.create({ key, name: input.name, permissions: input.permissions, isSystem: false });
      await r.audit.append(actor, { action: "role.create", entity: "Role", entityId: role.id, after: role });
      return role;
    });
  }

  private async loadRoles(ids: string[]): Promise<RoleRecord[]> {
    const all = await this.repos.roles.list();
    const roles = all.filter((r) => ids.includes(r.id));
    if (roles.length !== new Set(ids).size) throw new ValidationError({ roleIds: ["v.roles.unknown"] });
    return roles;
  }

  /** Only an owner can grant the owner role; nobody can grant permissions they do not hold. */
  private assertCanGrant(actor: Actor, roles: RoleRecord[]) {
    if (actor.permissions.has("*")) return;
    const isOwner = roles.some((r) => r.key === "owner");
    const actorIsOwner = ALL_PERMISSIONS.every((p) => actor.permissions.has(p));
    if (isOwner && !actorIsOwner) throw new BlockedError("CANNOT_GRANT_OWNER", "v.role.cannotGrantOwner", "roleIds");
    const missing = roles.flatMap((r) => r.permissions).filter((p) => !actor.permissions.has(p));
    if (missing.length && !actorIsOwner) throw new BlockedError("CANNOT_GRANT", "v.role.cannotGrantMore", "roleIds");
  }

  private async assertAnotherOwner(r: Repos, staffId: string) {
    const page = await r.staff.list({ limit: 100, activeOnly: true });
    const owners = page.items.filter((s) => s.id !== staffId && s.roles.some((x) => x.key === "owner"));
    if (owners.length === 0) throw new BlockedError("LAST_OWNER", "v.staff.lastOwner", "roleIds");
  }
}

export { DEFAULT_ROLES };
