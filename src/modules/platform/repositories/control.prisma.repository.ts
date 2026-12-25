import type { ControlDb } from "@/shared/db/control";
import type { Prisma } from "@/generated/control/client";
import { dateToDb, dbToDate } from "@/shared/dates";
import { StaleVersionError } from "@/shared/errors";
import type {
  ClientDomainRecord, ClientRecord, ClientWithSecret, MembershipRecord, ModuleSwitch, PlatformUser, SupportGrantRecord,
} from "../domain/types";
import type {
  ClientRepository, ControlRepositories, CreateClientData, DisplayTokenRepository, MembershipRepository, Page,
  PlatformAuditEntry, PlatformAuditRepository, SupportAccessRepository, UserRepository, WebhookRouteRepository,
} from "./control.repository";

type ClientRow = Prisma.ClientGetPayload<object>;

function toClient(row: ClientRow): ClientWithSecret {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    type: row.type,
    status: row.status,
    plan: row.plan,
    renewalDate: row.renewalDate ? dbToDate(row.renewalDate) : null,
    noticeDays: row.noticeDays,
    dbName: row.dbName,
    schemaVersion: row.schemaVersion,
    version: row.version,
    createdAt: row.createdAt,
    dbUrlEncrypted: row.dbUrlEncrypted,
  };
}

function publicClient(c: ClientWithSecret): ClientRecord {
  const { dbUrlEncrypted: _secret, ...rest } = c;
  return rest;
}

function toUser(row: { id: string; name: string; email: string; platformRole: "SUPER_ADMIN" | "SUPPORT" | null; twoFactorEnabled: boolean | null; locale: string }): PlatformUser {
  return {
    id: row.id, name: row.name, email: row.email, platformRole: row.platformRole,
    twoFactorEnabled: row.twoFactorEnabled ?? false, locale: row.locale,
  };
}

class PrismaClientRepository implements ClientRepository {
  constructor(private readonly db: ControlDb) {}

  async findByHostname(hostname: string) {
    const d = await this.db.clientDomain.findUnique({ where: { hostname }, include: { client: true } });
    return d ? toClient(d.client) : null;
  }
  async findById(id: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const row = await this.db.client.findUnique({ where: { id } });
    return row ? toClient(row) : null;
  }
  async findBySlug(slug: string) {
    const row = await this.db.client.findUnique({ where: { slug } });
    return row ? toClient(row) : null;
  }
  async firstActive() {
    const row = await this.db.client.findFirst({ orderBy: { createdAt: "asc" } });
    return row ? toClient(row) : null;
  }
  async list({ q, cursor, limit }: { q?: string; cursor?: string; limit: number }) {
    const rows = await this.db.client.findMany({
      where: q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { slug: { contains: q.toLowerCase() } }] } : undefined,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      include: { domains: { where: { isPrimary: true }, take: 1 } },
    });
    const page = rows.slice(0, limit);
    return {
      items: page.map((r) => ({ ...publicClient(toClient(r)), primaryHost: r.domains[0]?.hostname ?? null })),
      nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
    };
  }
  async listAll() {
    return (await this.db.client.findMany({ orderBy: { createdAt: "asc" } })).map(toClient);
  }
  async create(data: CreateClientData, actorId: string) {
    const row = await this.db.client.create({
      data: {
        slug: data.slug,
        name: data.name,
        type: data.type,
        dbName: data.dbName,
        dbUrlEncrypted: data.dbUrlEncrypted,
        renewalDate: data.renewalDate ? dateToDb(data.renewalDate) : null,
        domains: { create: data.hostnames.map((hostname, i) => ({ hostname, isPrimary: i === 0 })) },
        modules: { create: data.modules.map((m) => ({ moduleKey: m.moduleKey, enabled: m.enabled, updatedBy: actorId })) },
      },
    });
    return publicClient(toClient(row));
  }
  async update(id: string, expectedVersion: number, patch: Parameters<ClientRepository["update"]>[2]) {
    const { renewalDate, ...rest } = patch;
    const result = await this.db.client.updateMany({
      where: { id, version: expectedVersion },
      data: {
        ...rest,
        ...(renewalDate !== undefined ? { renewalDate: renewalDate ? dateToDb(renewalDate) : null } : {}),
        version: { increment: 1 },
      },
    });
    if (result.count === 0) throw new StaleVersionError();
    const row = await this.db.client.findUniqueOrThrow({ where: { id } });
    return publicClient(toClient(row));
  }
  async setSchemaVersion(id: string, schemaVersion: string) {
    await this.db.client.update({ where: { id }, data: { schemaVersion } });
  }
  async listModules(clientId: string): Promise<ModuleSwitch[]> {
    const rows = await this.db.clientModule.findMany({ where: { clientId } });
    return rows.map((r) => ({ moduleKey: r.moduleKey, enabled: r.enabled }));
  }
  async setModule(clientId: string, moduleKey: string, enabled: boolean, actorId: string) {
    await this.db.clientModule.upsert({
      where: { clientId_moduleKey: { clientId, moduleKey } },
      create: { clientId, moduleKey, enabled, updatedBy: actorId },
      update: { enabled, updatedBy: actorId },
    });
  }
  async domains(clientId: string): Promise<ClientDomainRecord[]> {
    return this.db.clientDomain.findMany({ where: { clientId }, orderBy: { createdAt: "asc" } });
  }
  async addDomain(clientId: string, hostname: string, isPrimary: boolean) {
    return this.db.clientDomain.create({ data: { clientId, hostname, isPrimary } });
  }
}

const userSelect = { id: true, name: true, email: true, platformRole: true, twoFactorEnabled: true, locale: true } as const;

class PrismaUserRepository implements UserRepository {
  constructor(private readonly db: ControlDb) {}
  async findById(id: string) {
    const row = await this.db.user.findUnique({ where: { id }, select: userSelect });
    return row ? toUser(row) : null;
  }
  async findByEmail(email: string) {
    const row = await this.db.user.findUnique({ where: { email: email.toLowerCase() }, select: userSelect });
    return row ? toUser(row) : null;
  }
  async setPlatformRole(userId: string, role: PlatformUser["platformRole"]) {
    await this.db.user.update({ where: { id: userId }, data: { platformRole: role } });
  }
  async listPlatformStaff() {
    const rows = await this.db.user.findMany({ where: { platformRole: { not: null } }, select: userSelect, orderBy: { name: "asc" } });
    return rows.map(toUser);
  }
}

class PrismaMembershipRepository implements MembershipRepository {
  constructor(private readonly db: ControlDb) {}
  async find(userId: string, clientId: string): Promise<MembershipRecord | null> {
    return this.db.membership.findUnique({ where: { userId_clientId: { userId, clientId } } });
  }
  async listForUser(userId: string) {
    return this.db.membership.findMany({ where: { userId } });
  }
  async listForClient(clientId: string) {
    const rows = await this.db.membership.findMany({ where: { clientId }, include: { user: { select: userSelect } } });
    return rows.map(({ user, ...m }) => ({ ...m, user: toUser(user) }));
  }
  async upsert(userId: string, clientId: string, data: { status: MembershipRecord["status"]; isOwner: boolean }) {
    return this.db.membership.upsert({
      where: { userId_clientId: { userId, clientId } },
      create: { userId, clientId, ...data },
      update: data,
    });
  }
}

class PrismaPlatformAuditRepository implements PlatformAuditRepository {
  constructor(private readonly db: ControlDb) {}
  async append(entry: PlatformAuditEntry) {
    await this.db.platformAuditLog.create({
      data: {
        actorId: entry.actorId,
        action: entry.action,
        entity: entry.entity,
        entityId: entry.entityId ?? null,
        before: (entry.before ?? undefined) as Prisma.InputJsonValue | undefined,
        after: (entry.after ?? undefined) as Prisma.InputJsonValue | undefined,
        reason: entry.reason ?? null,
        ip: entry.ip ?? null,
        requestId: entry.requestId ?? null,
      },
    });
  }
  async list({ cursor, limit, entity }: { cursor?: string; limit: number; entity?: string }): Promise<Page<PlatformAuditEntry & { id: string; createdAt: Date }>> {
    const rows = await this.db.platformAuditLog.findMany({
      where: { ...(entity ? { entity } : {}), ...(cursor ? { id: { lt: BigInt(cursor) } } : {}) },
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

class PrismaSupportAccessRepository implements SupportAccessRepository {
  constructor(private readonly db: ControlDb) {}
  async request(clientId: string, supportUserId: string, reason: string): Promise<SupportGrantRecord> {
    return this.db.supportAccessGrant.create({ data: { clientId, supportUserId, reason } });
  }
  async approve(grantId: string, clientId: string, approvedBy: string, expiresAt: Date) {
    const res = await this.db.supportAccessGrant.updateMany({
      where: { id: grantId, clientId, approvedAt: null, revokedAt: null },
      data: { approvedByUserId: approvedBy, approvedAt: new Date(), expiresAt },
    });
    if (res.count === 0) throw new StaleVersionError();
    return this.db.supportAccessGrant.findUniqueOrThrow({ where: { id: grantId } });
  }
  async revoke(grantId: string, clientId: string) {
    await this.db.supportAccessGrant.updateMany({ where: { id: grantId, clientId, revokedAt: null }, data: { revokedAt: new Date() } });
  }
  async activeGrant(clientId: string, supportUserId: string, now: Date) {
    return this.db.supportAccessGrant.findFirst({
      where: { clientId, supportUserId, approvedAt: { not: null }, revokedAt: null, expiresAt: { gt: now } },
      orderBy: { expiresAt: "desc" },
    });
  }
  async listForClient(clientId: string) {
    return this.db.supportAccessGrant.findMany({ where: { clientId }, orderBy: { requestedAt: "desc" }, take: 50 });
  }
  async log(entry: { grantId: string | null; clientId: string; supportUserId: string; action: string; target?: string; ip?: string | null }) {
    await this.db.supportAccessLog.create({
      data: { grantId: entry.grantId, clientId: entry.clientId, supportUserId: entry.supportUserId, action: entry.action, target: entry.target ?? null, ip: entry.ip ?? null },
    });
  }
}

class PrismaDisplayTokenRepository implements DisplayTokenRepository {
  constructor(private readonly db: ControlDb) {}
  async create(clientId: string, label: string, token: string) {
    await this.db.tvDisplayToken.create({ data: { clientId, label, token } });
  }
  async find(token: string) {
    const row = await this.db.tvDisplayToken.findUnique({ where: { token } });
    return row && !row.revokedAt ? { clientId: row.clientId, label: row.label } : null;
  }
  async list(clientId: string) {
    return this.db.tvDisplayToken.findMany({
      where: { clientId, revokedAt: null }, select: { token: true, label: true, createdAt: true }, orderBy: { createdAt: "desc" },
    });
  }
  async revoke(clientId: string, token: string) {
    await this.db.tvDisplayToken.updateMany({ where: { clientId, token }, data: { revokedAt: new Date() } });
  }
}

class PrismaWebhookRouteRepository implements WebhookRouteRepository {
  constructor(private readonly db: ControlDb) {}
  async create(clientId: string, provider: string, key: string) {
    await this.db.webhookRoute.create({ data: { clientId, provider, key } });
  }
  async find(key: string) {
    const row = await this.db.webhookRoute.findUnique({ where: { key } });
    return row && !row.revokedAt ? { clientId: row.clientId, provider: row.provider } : null;
  }
  async activeForClient(clientId: string) {
    const row = await this.db.webhookRoute.findFirst({ where: { clientId, revokedAt: null }, orderBy: { createdAt: "desc" } });
    return row ? { key: row.key, provider: row.provider } : null;
  }
  async revokeForClient(clientId: string) {
    await this.db.webhookRoute.updateMany({ where: { clientId, revokedAt: null }, data: { revokedAt: new Date() } });
  }
}

export function createControlRepositories(db: ControlDb): ControlRepositories {
  return {
    clients: new PrismaClientRepository(db),
    users: new PrismaUserRepository(db),
    memberships: new PrismaMembershipRepository(db),
    audit: new PrismaPlatformAuditRepository(db),
    support: new PrismaSupportAccessRepository(db),
    displays: new PrismaDisplayTokenRepository(db),
    webhooks: new PrismaWebhookRouteRepository(db),
  };
}
