import { BlockedError, NotFoundError } from "@/shared/errors";
import type { SupportGrantRecord } from "../domain/types";
import type { ControlRepositories } from "../repositories/control.repository";

/**
 * Support staff cannot open patient records unless the client approved a
 * time-limited grant. Every use of a grant is logged.
 */
export class SupportAccessService {
  constructor(private readonly repos: Pick<ControlRepositories, "support" | "audit" | "users">) {}

  async request(supportUserId: string, clientId: string, reason: string, meta: { ip: string | null; requestId: string }) {
    const user = await this.repos.users.findById(supportUserId);
    if (!user?.platformRole) throw new BlockedError("NOT_PLATFORM_STAFF", "errors.forbidden");
    const grant = await this.repos.support.request(clientId, supportUserId, reason);
    await this.repos.audit.append({ actorId: supportUserId, action: "support.request", entity: "SupportAccessGrant", entityId: grant.id, after: { clientId, reason }, ...meta });
    return grant;
  }

  /** Called by the client's owner/admin from the clinic settings. */
  async approve(approverUserId: string, clientId: string, grantId: string, hours: number, meta: { ip: string | null; requestId: string }) {
    if (hours < 1 || hours > 72) throw new BlockedError("GRANT_HOURS", "v.support.hours", "hours");
    const grant = await this.repos.support.approve(grantId, clientId, approverUserId, new Date(Date.now() + hours * 3_600_000));
    await this.repos.audit.append({ actorId: approverUserId, action: "support.approve", entity: "SupportAccessGrant", entityId: grantId, after: { hours }, ...meta });
    return grant;
  }

  async revoke(userId: string, clientId: string, grantId: string, meta: { ip: string | null; requestId: string }) {
    await this.repos.support.revoke(grantId, clientId);
    await this.repos.audit.append({ actorId: userId, action: "support.revoke", entity: "SupportAccessGrant", entityId: grantId, ...meta });
  }

  list(clientId: string): Promise<SupportGrantRecord[]> {
    return this.repos.support.listForClient(clientId);
  }

  async requireActive(clientId: string, supportUserId: string): Promise<SupportGrantRecord> {
    const grant = await this.repos.support.activeGrant(clientId, supportUserId, new Date());
    if (!grant) throw new NotFoundError("supportGrant");
    return grant;
  }

  async logUse(grant: SupportGrantRecord, action: string, target: string, ip: string | null) {
    await this.repos.support.log({ grantId: grant.id, clientId: grant.clientId, supportUserId: grant.supportUserId, action, target, ip });
  }
}
