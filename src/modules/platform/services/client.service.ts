import {
  MODULE_KEYS, defaultModulesFor, dependents, effectiveModules, getModule, missingDependencies, type ClientType, type ModuleKey,
} from "@/modules/registry";
import { istDate } from "@/shared/dates";
import { BlockedError, NotFoundError } from "@/shared/errors";
import { accessModeFor, type ClientRecord, type ClientSummary } from "../domain/types";
import type { ControlRepositories } from "../repositories/control.repository";
import type { CreateClientInput, SetModuleInput, UpdateClientInput } from "../schemas/client.schemas";

export interface PlatformActor {
  userId: string;
  name: string;
  platformRole: "SUPER_ADMIN" | "SUPPORT";
  ip: string | null;
  requestId: string;
}

/** Infrastructure port: creates and seeds a client database. */
export interface TenantProvisionerPort {
  provision(slug: string): Promise<{ dbName: string; dbUrlEncrypted: string; schemaVersion: string | undefined }>;
  seed(dbUrlEncrypted: string, input: { clinicName: string; owner: { userId: string; name: string; email: string } }): Promise<void>;
  rootHostname(): string;
}

export interface IdentityPort {
  ensureUser(input: { email: string; name: string; password?: string }): Promise<{ userId: string; created: boolean }>;
}

export function clientDbName(slug: string): string {
  return `setu_t_${slug.replace(/-/g, "_")}`;
}

export class ClientService {
  constructor(
    private readonly repos: ControlRepositories,
    private readonly provisioner: TenantProvisionerPort,
    private readonly identity: IdentityPort,
  ) {}

  list(params: { q?: string; cursor?: string; limit: number }) {
    return this.repos.clients.list(params);
  }

  async get(clientId: string): Promise<ClientSummary & { domains: string[]; access: ReturnType<typeof accessModeFor> }> {
    const c = await this.repos.clients.findById(clientId);
    if (!c) throw new NotFoundError("client");
    const { dbUrlEncrypted: _s, ...client } = c;
    const [switches, domains] = await Promise.all([this.repos.clients.listModules(clientId), this.repos.clients.domains(clientId)]);
    return {
      ...client,
      primaryHost: domains.find((d) => d.isPrimary)?.hostname ?? null,
      domains: domains.map((d) => d.hostname),
      enabledModules: [...effectiveModules(client.type, switches)],
      access: accessModeFor(client, istDate()),
    };
  }

  async create(actor: PlatformActor, input: CreateClientInput): Promise<ClientRecord> {
    this.assertSuperAdmin(actor);
    if (await this.repos.clients.findBySlug(input.slug)) throw new BlockedError("SLUG_TAKEN", "v.slug.taken", "slug");
    const { userId } = await this.identity.ensureUser({ email: input.ownerEmail, name: input.ownerName, password: input.ownerPassword });
    const { dbName, dbUrlEncrypted, schemaVersion } = await this.provisioner.provision(input.slug);
    await this.provisioner.seed(dbUrlEncrypted, { clinicName: input.name, owner: { userId, name: input.ownerName, email: input.ownerEmail } });
    const defaults = new Set(defaultModulesFor(input.type));
    const client = await this.repos.clients.create(
      {
        slug: input.slug,
        name: input.name,
        type: input.type,
        dbName,
        dbUrlEncrypted,
        renewalDate: input.renewalDate ?? null,
        hostnames: [`${input.slug}.${this.provisioner.rootHostname()}`],
        modules: MODULE_KEYS.map((k) => ({ moduleKey: k, enabled: defaults.has(k) })),
      },
      actor.userId,
    );
    if (schemaVersion) await this.repos.clients.setSchemaVersion(client.id, schemaVersion);
    await this.repos.memberships.upsert(userId, client.id, { status: "ACTIVE", isOwner: true });
    await this.repos.audit.append({
      actorId: actor.userId, action: "client.create", entity: "Client", entityId: client.id,
      after: { slug: client.slug, name: client.name, type: client.type }, ip: actor.ip, requestId: actor.requestId,
    });
    return client;
  }

  /**
   * Changing the type resets the module switches to the new type's defaults.
   * Data of switched-off modules is kept; nothing is deleted.
   */
  async update(actor: PlatformActor, input: UpdateClientInput): Promise<ClientRecord> {
    this.assertSuperAdmin(actor);
    const before = await this.repos.clients.findById(input.clientId);
    if (!before) throw new NotFoundError("client");
    const after = await this.repos.clients.update(input.clientId, input.version, {
      name: input.name, type: input.type, plan: input.plan, renewalDate: input.renewalDate ?? null,
      noticeDays: input.noticeDays, status: input.status,
    });
    if (before.type !== input.type) {
      const defaults = new Set(defaultModulesFor(input.type as ClientType));
      const current = effectiveModules(before.type, await this.repos.clients.listModules(input.clientId));
      for (const key of MODULE_KEYS) {
        // Keep opt-in modules (23) as they were; everything else follows the new type.
        const enabled = getModule(key)?.optIn ? current.has(key) : defaults.has(key);
        await this.repos.clients.setModule(input.clientId, key, enabled, actor.userId);
      }
    }
    const { dbUrlEncrypted: _a, ...beforePublic } = before;
    await this.repos.audit.append({
      actorId: actor.userId, action: "client.update", entity: "Client", entityId: input.clientId,
      before: beforePublic, after, reason: input.reason, ip: actor.ip, requestId: actor.requestId,
    });
    return after;
  }

  async setModule(actor: PlatformActor, input: SetModuleInput): Promise<ModuleKey[]> {
    this.assertSuperAdmin(actor);
    const client = await this.repos.clients.findById(input.clientId);
    if (!client) throw new NotFoundError("client");
    const key = input.moduleKey as ModuleKey;
    const mod = getModule(key);
    if (!mod) throw new NotFoundError("module");
    if (mod.alwaysOn && !input.enabled) throw new BlockedError("MODULE_ALWAYS_ON", "v.module.alwaysOn", "enabled");
    const enabled = effectiveModules(client.type, await this.repos.clients.listModules(input.clientId));
    if (input.enabled) {
      const missing = missingDependencies(key, enabled);
      if (missing.length) throw new BlockedError("MODULE_DEPENDENCY", "v.module.needs", "enabled", { modules: missing.join(", ") });
    } else {
      const deps = dependents(key, enabled);
      if (deps.length) throw new BlockedError("MODULE_DEPENDENTS", "v.module.usedBy", "enabled", { modules: deps.join(", ") });
    }
    await this.repos.clients.setModule(input.clientId, key, input.enabled, actor.userId);
    await this.repos.audit.append({
      actorId: actor.userId, action: input.enabled ? "module.enable" : "module.disable", entity: "Client", entityId: input.clientId,
      after: { module: key }, ip: actor.ip, requestId: actor.requestId,
    });
    return [...effectiveModules(client.type, await this.repos.clients.listModules(input.clientId))];
  }

  private assertSuperAdmin(actor: PlatformActor) {
    if (actor.platformRole !== "SUPER_ADMIN") throw new BlockedError("SUPER_ADMIN_ONLY", "errors.forbidden");
  }
}
