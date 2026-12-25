import type { TenantDbOrTx } from "@/shared/db/tenant";
import { StaleVersionError } from "@/shared/errors";
import type { RoleRecord, StaffRecord, StaffWithPermissions } from "../domain/types";
import type { RoleRepository, StaffRepository } from "./staff.repository";

const staffInclude = { roles: { include: { role: true } } } as const;

type StaffRow = {
  id: string; userId: string; name: string; email: string; phone: string | null; branchId: string; departmentId: string | null;
  active: boolean; version: number;
  roles: { role: { id: string; key: string; name: string; permissions: string[] } }[];
};

function toStaff(row: StaffRow): StaffRecord {
  return {
    id: row.id, userId: row.userId, name: row.name, email: row.email, phone: row.phone, branchId: row.branchId,
    departmentId: row.departmentId, active: row.active, version: row.version,
    roles: row.roles.map((r) => ({ id: r.role.id, key: r.role.key, name: r.role.name })),
  };
}

export class PrismaStaffRepository implements StaffRepository {
  constructor(private readonly db: TenantDbOrTx) {}
  async findByUserId(userId: string): Promise<StaffWithPermissions | null> {
    const row = await this.db.staff.findUnique({ where: { userId }, include: staffInclude });
    if (!row) return null;
    const permissions = [...new Set(row.roles.flatMap((r) => r.role.permissions))];
    return { ...toStaff(row), permissions };
  }
  async findById(id: string) {
    const row = await this.db.staff.findUnique({ where: { id }, include: staffInclude });
    return row ? toStaff(row) : null;
  }
  async list({ q, cursor, limit, activeOnly }: { q?: string; cursor?: string; limit: number; activeOnly?: boolean }) {
    const rows = await this.db.staff.findMany({
      where: {
        ...(activeOnly ? { active: true } : {}),
        ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" as const } }, { email: { contains: q.toLowerCase() } }] } : {}),
      },
      include: staffInclude,
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, limit);
    return { items: page.map(toStaff), nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null };
  }
  async create(data: Parameters<StaffRepository["create"]>[0], actorId: string) {
    const { roleIds, ...rest } = data;
    const row = await this.db.staff.create({
      data: { ...rest, createdBy: actorId, roles: { create: roleIds.map((roleId) => ({ roleId })) } },
      include: staffInclude,
    });
    return toStaff(row);
  }
  async update(id: string, expectedVersion: number, patch: Parameters<StaffRepository["update"]>[2]) {
    const res = await this.db.staff.updateMany({ where: { id, version: expectedVersion }, data: { ...patch, version: { increment: 1 } } });
    if (res.count === 0) throw new StaleVersionError();
    return toStaff(await this.db.staff.findUniqueOrThrow({ where: { id }, include: staffInclude }));
  }
  async setRoles(id: string, roleIds: string[]) {
    await this.db.staffRole.deleteMany({ where: { staffId: id } });
    if (roleIds.length) await this.db.staffRole.createMany({ data: roleIds.map((roleId) => ({ staffId: id, roleId })) });
  }
}

export class PrismaRoleRepository implements RoleRepository {
  constructor(private readonly db: TenantDbOrTx) {}
  list(): Promise<RoleRecord[]> {
    return this.db.role.findMany({ orderBy: [{ isSystem: "desc" }, { name: "asc" }] });
  }
  findById(id: string) {
    return this.db.role.findUnique({ where: { id } });
  }
  findByKeys(keys: string[]) {
    return this.db.role.findMany({ where: { key: { in: keys } } });
  }
  create(data: { key: string; name: string; permissions: string[]; isSystem: boolean }) {
    return this.db.role.create({ data });
  }
  async update(id: string, expectedVersion: number, patch: { name?: string; permissions?: string[] }) {
    const res = await this.db.role.updateMany({ where: { id, version: expectedVersion }, data: { ...patch, version: { increment: 1 } } });
    if (res.count === 0) throw new StaleVersionError();
    return this.db.role.findUniqueOrThrow({ where: { id } });
  }
}
