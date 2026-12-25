import type { TenantDbOrTx } from "@/shared/db/tenant";
import type { Prisma } from "@/generated/tenant/client";
import { NotFoundError, StaleVersionError } from "@/shared/errors";
import type { Actor, AuditEntry, Branch, Department } from "../domain/types";
import type {
  AuditRepository, BranchRepository, CoreRepositories, CounterRepository, IdempotencyRepository, SettingRepository,
} from "./core.repository";

const branchSelect = { id: true, code: true, name: true, address: true, phone: true, gstin: true, stateCode: true, isDefault: true, active: true } as const;
const deptSelect = { id: true, branchId: true, name: true, active: true, isDefault: true } as const;

/** Prisma JSON cannot hold BigInt/Date safely; normalise for audit snapshots. */
export function toJson(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  return JSON.parse(JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? v.toString() : v))) as Prisma.InputJsonValue;
}

class PrismaBranchRepository implements BranchRepository {
  constructor(private readonly db: TenantDbOrTx) {}
  async defaultBranch(): Promise<Branch> {
    const b = await this.db.branch.findFirst({ where: { isDefault: true }, select: branchSelect });
    if (!b) throw new NotFoundError("branch");
    return b;
  }
  list() {
    return this.db.branch.findMany({ select: branchSelect, orderBy: [{ isDefault: "desc" }, { name: "asc" }] });
  }
  findById(id: string) {
    return this.db.branch.findUnique({ where: { id }, select: branchSelect });
  }
  create(data: Omit<Branch, "id">, actorId: string) {
    return this.db.branch.create({ data: { ...data, createdBy: actorId }, select: branchSelect });
  }
  departments(branchId?: string): Promise<Department[]> {
    return this.db.department.findMany({ where: branchId ? { branchId } : {}, select: deptSelect, orderBy: { name: "asc" } });
  }
  createDepartment(data: { branchId: string; name: string; isDefault?: boolean }, actorId: string) {
    return this.db.department.create({ data: { ...data, isDefault: data.isDefault ?? false, createdBy: actorId }, select: deptSelect });
  }
  async staffBranchIds(staffId: string) {
    return (await this.db.staffBranch.findMany({ where: { staffId }, select: { branchId: true } })).map((r) => r.branchId);
  }
  async setStaffBranches(staffId: string, branchIds: string[], actorId: string) {
    await this.db.staffBranch.deleteMany({ where: { staffId, branchId: { notIn: branchIds } } });
    if (branchIds.length) await this.db.staffBranch.createMany({ data: branchIds.map((branchId) => ({ staffId, branchId, createdBy: actorId })), skipDuplicates: true });
  }
}

class PrismaSettingRepository implements SettingRepository {
  constructor(private readonly db: TenantDbOrTx) {}
  async get<T>(key: string) {
    const row = await this.db.setting.findUnique({ where: { key } });
    return row ? { value: row.value as T, version: row.version } : null;
  }
  async set(key: string, value: unknown, actorId: string, expectedVersion?: number) {
    const json = toJson(value) ?? {};
    if (expectedVersion === undefined) {
      const row = await this.db.setting.upsert({
        where: { key },
        create: { key, value: json, updatedBy: actorId },
        update: { value: json, updatedBy: actorId, version: { increment: 1 } },
      });
      return row.version;
    }
    const res = await this.db.setting.updateMany({
      where: { key, version: expectedVersion },
      data: { value: json, updatedBy: actorId, version: { increment: 1 } },
    });
    if (res.count === 0) {
      const exists = await this.db.setting.findUnique({ where: { key } });
      if (exists || expectedVersion !== 0) throw new StaleVersionError();
      await this.db.setting.create({ data: { key, value: json, updatedBy: actorId } });
      return 0;
    }
    return expectedVersion + 1;
  }
  async all() {
    const rows = await this.db.setting.findMany();
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  }
}

class PrismaCounterRepository implements CounterRepository {
  constructor(private readonly db: TenantDbOrTx) {}
  async next(key: string, scope: string): Promise<number> {
    const rows = await this.db.$queryRaw<{ value: number }[]>`
      INSERT INTO "Counter" (key, scope, value) VALUES (${key}, ${scope}, 1)
      ON CONFLICT (key, scope) DO UPDATE SET value = "Counter".value + 1
      RETURNING value`;
    const v = rows[0]?.value;
    if (v === undefined) throw new Error("Counter did not return a value");
    return Number(v);
  }
}

class PrismaAuditRepository implements AuditRepository {
  constructor(private readonly db: TenantDbOrTx) {}
  async append(actor: Actor, entry: AuditEntry) {
    await this.db.auditLog.create({
      data: {
        actorId: actor.id,
        actorName: actor.isSupport ? `${actor.name} (support)` : actor.name,
        action: entry.action,
        entity: entry.entity,
        entityId: entry.entityId ?? null,
        before: toJson(entry.before),
        after: toJson(entry.after),
        reason: entry.reason ?? null,
        ip: actor.ip,
        requestId: actor.requestId,
        branchId: /^[0-9a-f-]{36}$/i.test(actor.branchId) ? actor.branchId : null,
      },
    });
  }
  async list({ entity, entityId, actorId, cursor, limit }: { entity?: string; entityId?: string; actorId?: string; cursor?: string; limit: number }) {
    const rows = await this.db.auditLog.findMany({
      where: {
        ...(entity ? { entity } : {}),
        ...(entityId ? { entityId } : {}),
        ...(actorId ? { actorId } : {}),
        ...(cursor && /^\d+$/.test(cursor) ? { id: { lt: BigInt(cursor) } } : {}),
      },
      orderBy: { id: "desc" },
      take: limit + 1,
    });
    const page = rows.slice(0, limit);
    return {
      items: page.map((r) => ({ ...r, id: r.id.toString() })),
      nextCursor: rows.length > limit ? (page.at(-1)?.id.toString() ?? null) : null,
    };
  }
}

class PrismaIdempotencyRepository implements IdempotencyRepository {
  constructor(private readonly db: TenantDbOrTx) {}
  async claim(scope: string, key: string, actorId: string) {
    // ON CONFLICT DO NOTHING waits for a concurrent insert of the same key and
    // never aborts the surrounding transaction (unlike a unique violation).
    const inserted = await this.db.$queryRaw<{ key: string }[]>`
      INSERT INTO "IdempotencyKey" (scope, key, "actorId", "createdAt") VALUES (${scope}, ${key}, ${actorId}, now())
      ON CONFLICT (scope, key) DO NOTHING RETURNING key`;
    if (inserted.length > 0) return { firstTime: true as const };
    const row = await this.db.idempotencyKey.findUnique({ where: { scope_key: { scope, key } } });
    return { firstTime: false as const, result: row?.result ?? null };
  }
  async complete(scope: string, key: string, result: unknown) {
    await this.db.idempotencyKey.update({ where: { scope_key: { scope, key } }, data: { result: toJson(result) ?? {} } });
  }
  async deleteOlderThan(cutoff: Date) {
    const r = await this.db.idempotencyKey.deleteMany({ where: { createdAt: { lt: cutoff } } });
    return r.count;
  }
}

export function createCoreRepositories(db: TenantDbOrTx): CoreRepositories {
  return {
    branches: new PrismaBranchRepository(db),
    settings: new PrismaSettingRepository(db),
    counters: new PrismaCounterRepository(db),
    audit: new PrismaAuditRepository(db),
    idempotency: new PrismaIdempotencyRepository(db),
  };
}
