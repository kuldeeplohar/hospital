import type { ClientType } from "@/modules/registry";
import type {
  ClientDomainRecord, ClientRecord, ClientStatus, ClientWithSecret, MembershipRecord, ModuleSwitch, PlatformUser,
  SupportGrantRecord,
} from "../domain/types";

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface CreateClientData {
  slug: string;
  name: string;
  type: ClientType;
  dbName: string;
  dbUrlEncrypted: string;
  renewalDate: string | null;
  hostnames: string[];
  modules: ModuleSwitch[];
}

export interface ClientRepository {
  findByHostname(hostname: string): Promise<ClientWithSecret | null>;
  findById(id: string): Promise<ClientWithSecret | null>;
  findBySlug(slug: string): Promise<ClientWithSecret | null>;
  firstActive(): Promise<ClientWithSecret | null>;
  list(params: { q?: string; cursor?: string; limit: number }): Promise<Page<ClientRecord & { primaryHost: string | null }>>;
  listAll(): Promise<ClientWithSecret[]>;
  create(data: CreateClientData, actorId: string): Promise<ClientRecord>;
  update(
    id: string,
    expectedVersion: number,
    patch: Partial<{ name: string; type: ClientType; status: ClientStatus; plan: string; renewalDate: string | null; noticeDays: number; schemaVersion: string }>,
  ): Promise<ClientRecord>;
  setSchemaVersion(id: string, schemaVersion: string): Promise<void>;
  listModules(clientId: string): Promise<ModuleSwitch[]>;
  setModule(clientId: string, moduleKey: string, enabled: boolean, actorId: string): Promise<void>;
  domains(clientId: string): Promise<ClientDomainRecord[]>;
  addDomain(clientId: string, hostname: string, isPrimary: boolean): Promise<ClientDomainRecord>;
}

export interface UserRepository {
  findById(id: string): Promise<PlatformUser | null>;
  findByEmail(email: string): Promise<PlatformUser | null>;
  setPlatformRole(userId: string, role: PlatformUser["platformRole"]): Promise<void>;
  listPlatformStaff(): Promise<PlatformUser[]>;
}

export interface MembershipRepository {
  find(userId: string, clientId: string): Promise<MembershipRecord | null>;
  listForUser(userId: string): Promise<MembershipRecord[]>;
  listForClient(clientId: string): Promise<(MembershipRecord & { user: PlatformUser })[]>;
  upsert(userId: string, clientId: string, data: { status: MembershipRecord["status"]; isOwner: boolean }): Promise<MembershipRecord>;
}

export interface PlatformAuditEntry {
  actorId: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
  ip?: string | null;
  requestId?: string | null;
}

export interface PlatformAuditRepository {
  append(entry: PlatformAuditEntry): Promise<void>;
  list(params: { cursor?: string; limit: number; entity?: string }): Promise<Page<PlatformAuditEntry & { id: string; createdAt: Date }>>;
}

export interface SupportAccessRepository {
  request(clientId: string, supportUserId: string, reason: string): Promise<SupportGrantRecord>;
  approve(grantId: string, clientId: string, approvedBy: string, expiresAt: Date): Promise<SupportGrantRecord>;
  revoke(grantId: string, clientId: string): Promise<void>;
  activeGrant(clientId: string, supportUserId: string, now: Date): Promise<SupportGrantRecord | null>;
  listForClient(clientId: string): Promise<SupportGrantRecord[]>;
  log(entry: { grantId: string | null; clientId: string; supportUserId: string; action: string; target?: string; ip?: string | null }): Promise<void>;
}

export interface DisplayTokenRepository {
  create(clientId: string, label: string, token: string): Promise<void>;
  find(token: string): Promise<{ clientId: string; label: string } | null>;
  list(clientId: string): Promise<{ token: string; label: string; createdAt: Date }[]>;
  revoke(clientId: string, token: string): Promise<void>;
}

export interface WebhookRouteRepository {
  create(clientId: string, provider: string, key: string): Promise<void>;
  find(key: string): Promise<{ clientId: string; provider: string } | null>;
  activeForClient(clientId: string): Promise<{ key: string; provider: string } | null>;
  revokeForClient(clientId: string): Promise<void>;
}

export interface ControlRepositories {
  clients: ClientRepository;
  users: UserRepository;
  memberships: MembershipRepository;
  audit: PlatformAuditRepository;
  support: SupportAccessRepository;
  displays: DisplayTokenRepository;
  webhooks: WebhookRouteRepository;
}
