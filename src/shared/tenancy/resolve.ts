import "server-only";
import { effectiveModules, type ModuleKey } from "@/modules/registry";
import { accessModeFor, type AccessInfo, type ClientRecord } from "@/modules/platform/domain/types";
import { createControlRepositories } from "@/modules/platform/repositories/control.prisma.repository";
import { decrypt, keyRing } from "@/shared/crypto";
import { controlDb } from "@/shared/db/control";
import { tenantPools, type TenantDb } from "@/shared/db/tenant";
import { istDate } from "@/shared/dates";
import { env, rootHost } from "@/shared/env";
import { classifyHostname, type HostKind } from "./host";

export type { HostKind } from "./host";

/** Classifies a Host header. Never trusts a client id from the browser. */
export function classifyHost(hostHeader: string | null, root: string = rootHost()): HostKind {
  return classifyHostname(hostHeader, root);
}

export interface ResolvedTenant {
  client: ClientRecord;
  modules: Set<ModuleKey>;
  access: AccessInfo;
  db: TenantDb;
}

async function load(clientRow: (ClientRecord & { dbUrlEncrypted: string }) | null): Promise<ResolvedTenant | null> {
  if (!clientRow) return null;
  const repos = createControlRepositories(controlDb());
  const switches = await repos.clients.listModules(clientRow.id);
  const { dbUrlEncrypted, ...client } = clientRow;
  const url = decrypt(dbUrlEncrypted, keyRing());
  return {
    client,
    modules: effectiveModules(client.type, switches),
    access: accessModeFor(client, istDate()),
    db: tenantPools().get(client.id, url),
  };
}

export async function resolveTenantByHost(hostHeader: string | null): Promise<ResolvedTenant | null> {
  const repos = createControlRepositories(controlDb());
  if (env().SINGLE_TENANT) {
    const slug = env().SINGLE_TENANT_SLUG;
    return load(await (slug ? repos.clients.findBySlug(slug) : repos.clients.firstActive()));
  }
  const kind = classifyHost(hostHeader);
  if (kind.kind !== "client") return null;
  return load(await repos.clients.findByHostname(kind.hostname));
}

export async function resolveTenantById(clientId: string): Promise<ResolvedTenant | null> {
  const repos = createControlRepositories(controlDb());
  return load(await repos.clients.findById(clientId));
}
