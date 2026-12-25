import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { randomUUID } from "node:crypto";
import { randomToken, sha256 } from "@/shared/crypto";
import { ALL_PERMISSIONS, moduleOfPermission, type ModuleKey, type Permission } from "@/modules/registry";
import type { Actor, Branch } from "@/modules/core/domain/types";
import { BranchService } from "@/modules/core/services/branch.service";
import type { StaffWithPermissions } from "@/modules/auth/domain/types";
import { TWO_FACTOR_ROLE_KEYS } from "@/modules/auth/domain/types";
import { createControlRepositories } from "@/modules/platform/repositories/control.prisma.repository";
import type { PlatformUser, SupportGrantRecord } from "@/modules/platform/domain/types";
import { controlDb } from "@/shared/db/control";
import { createTenantContainer, type TenantContainer } from "@/shared/container";
import { resolveTenantByHost, type ResolvedTenant } from "@/shared/tenancy/resolve";
import { auth } from "./auth";
import { identityService } from "./identity";

export interface RequestMeta {
  host: string | null;
  ip: string | null;
  requestId: string;
  userAgent: string | null;
}

export const requestMeta = cache(async (): Promise<RequestMeta> => {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  return {
    host: h.get("x-forwarded-host") && process.env.TRUST_PROXY === "true" ? h.get("x-forwarded-host") : h.get("host"),
    ip: forwarded || h.get("x-real-ip") || null,
    requestId: h.get("x-request-id") ?? randomUUID(),
    userAgent: h.get("user-agent"),
  };
});

export const currentTenant = cache(async (): Promise<ResolvedTenant | null> => {
  const meta = await requestMeta();
  return resolveTenantByHost(meta.host);
});

export const currentSession = cache(async () => {
  return auth().api.getSession({ headers: await headers() });
});

export const currentUser = cache(async (): Promise<PlatformUser | null> => {
  const session = await currentSession();
  if (!session) return null;
  return createControlRepositories(controlDb()).users.findById(session.user.id);
});

export interface ClinicContext {
  tenant: ResolvedTenant;
  user: PlatformUser;
  staff: StaffWithPermissions | null;
  actor: Actor;
  permissions: ReadonlySet<string>;
  services: TenantContainer;
  supportGrant: SupportGrantRecord | null;
  meta: RequestMeta;
  /** Branches this person may switch to (empty when multi-branch is off). */
  branches: Branch[];
}

/** Cookie holding the branch chosen in the switcher; always re-checked against the allowed list. */
export const BRANCH_COOKIE = "setu_branch";

export type GuardFailureReason =
  | "NO_TENANT"
  | "UNAUTHENTICATED"
  | "NOT_MEMBER"
  | "TWO_FACTOR_SETUP"
  | "FORBIDDEN"
  | "MODULE_OFF"
  | "READ_ONLY";

export interface GuardFailure {
  reason: GuardFailureReason;
  module?: string;
}

export type ContextResult = { ok: true; ctx: ClinicContext } | { ok: false; failure: GuardFailure };

/** Short-lived document links point at the clinic's own address. */
export function docLinksFor(host: string | null) {
  const proto = new URL(process.env.APP_URL ?? "http://localhost:3000").protocol;
  return {
    baseUrl: `${proto}//${host ?? "localhost"}`,
    newToken: () => {
      const token = randomToken(24);
      return { token, hash: sha256(token) };
    },
  };
}

/** The client membership port used by staff management. */
function staffIdentityFor(clientId: string) {
  const repos = createControlRepositories(controlDb());
  return {
    ensureUser: identityService.ensureUser,
    async setMembership(userId: string, status: "ACTIVE" | "DISABLED", isOwner: boolean) {
      await repos.memberships.upsert(userId, clientId, { status, isOwner });
    },
  };
}

/**
 * Loads the clinic context for this request: client from the hostname, the
 * signed-in user, and proof that the user belongs to this client. Runs on
 * every request; never trusts a client id sent by the browser.
 */
export const loadClinicContext = cache(async (): Promise<ContextResult> => {
  const meta = await requestMeta();
  const tenant = await currentTenant();
  if (!tenant) return { ok: false, failure: { reason: "NO_TENANT" } };
  const session = await currentSession();
  if (!session) return { ok: false, failure: { reason: "UNAUTHENTICATED" } };
  const controlRepos = createControlRepositories(controlDb());
  const user = await controlRepos.users.findById(session.user.id);
  if (!user) return { ok: false, failure: { reason: "UNAUTHENTICATED" } };

  const services = createTenantContainer(tenant.db, { staffIdentity: staffIdentityFor(tenant.client.id), docLinks: docLinksFor(meta.host) });
  const membership = await controlRepos.memberships.find(user.id, tenant.client.id);
  let staff: StaffWithPermissions | null = null;
  let permissions: Set<string>;
  let supportGrant: SupportGrantRecord | null = null;
  let branchId: string;
  let allowedBranches: Branch[] = [];

  if (membership && membership.status === "ACTIVE") {
    staff = await services.repos.staff.findByUserId(user.id);
    if (!staff || !staff.active) return { ok: false, failure: { reason: "NOT_MEMBER" } };
    permissions = new Set(staff.permissions);
    branchId = staff.branchId;
    if (tenant.modules.has("extensions")) {
      // Multi-branch: the branch chosen in the switcher, only if this person may work there.
      allowedBranches = await services.branches.allowedFor({ staffId: staff.id, homeBranchId: staff.branchId, permissions });
      branchId = BranchService.pick((await cookies()).get(BRANCH_COOKIE)?.value, allowedBranches, staff.branchId);
    }
    const needs2fa = user.platformRole !== null || membership.isOwner || staff.roles.some((r) => (TWO_FACTOR_ROLE_KEYS as readonly string[]).includes(r.key));
    if (needs2fa && !user.twoFactorEnabled) {
      return { ok: false, failure: { reason: "TWO_FACTOR_SETUP" } };
    }
  } else if (user.platformRole) {
    // Platform support staff: only with a time-limited grant approved by the client.
    supportGrant = await controlRepos.support.activeGrant(tenant.client.id, user.id, new Date());
    if (!supportGrant) return { ok: false, failure: { reason: "NOT_MEMBER" } };
    if (!user.twoFactorEnabled) return { ok: false, failure: { reason: "TWO_FACTOR_SETUP" } };
    permissions = new Set(ALL_PERMISSIONS.filter((p) => p.endsWith(".view") || p === "patient.clinical.view"));
    branchId = (await services.repos.branches.defaultBranch()).id;
    await controlRepos.support.log({
      grantId: supportGrant.id, clientId: tenant.client.id, supportUserId: user.id, action: "access", target: meta.requestId, ip: meta.ip,
    });
  } else {
    return { ok: false, failure: { reason: "NOT_MEMBER" } };
  }

  const actor: Actor = {
    id: staff?.id ?? `support:${user.id}`,
    userId: user.id,
    name: staff?.name ?? user.name,
    branchId,
    permissions,
    ip: meta.ip,
    requestId: meta.requestId,
    isSupport: supportGrant !== null,
    roleKeys: staff?.roles.map((r) => r.key) ?? [],
    branchScoped: tenant.modules.has("extensions") && supportGrant === null,
  };
  return { ok: true, ctx: { tenant, user, staff, actor, permissions, services, supportGrant, meta, branches: allowedBranches } };
});

export interface AccessRequirement {
  permission?: Permission | Permission[];
  module?: ModuleKey;
  /** true for anything that changes data; blocked when the client is read-only. */
  write?: boolean;
}

/** Module first (feature off), then permission, then read-only. */
export function checkAccess(ctx: ClinicContext, req: AccessRequirement): GuardFailure | null {
  const perms = req.permission === undefined ? [] : Array.isArray(req.permission) ? req.permission : [req.permission];
  const modules = new Set<string>([...(req.module ? [req.module] : []), ...perms.map((p) => moduleOfPermission(p)).filter((m): m is ModuleKey => !!m)]);
  for (const m of modules) if (!ctx.tenant.modules.has(m as ModuleKey)) return { reason: "MODULE_OFF", module: m };
  if (perms.length && !perms.some((p) => ctx.permissions.has(p))) return { reason: "FORBIDDEN" };
  if (req.write && (ctx.tenant.access.mode === "READ_ONLY" || ctx.actor.isSupport)) return { reason: "READ_ONLY" };
  return null;
}

export function hasPermission(ctx: Pick<ClinicContext, "permissions" | "tenant">, permission: Permission): boolean {
  const m = moduleOfPermission(permission);
  return ctx.permissions.has(permission) && (!m || ctx.tenant.modules.has(m));
}
