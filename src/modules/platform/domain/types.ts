import type { ClientType, ModuleKey } from "@/modules/registry";
import { addDays, type IsoDate } from "@/shared/dates";

export type ClientStatus = "ACTIVE" | "NOTICE" | "READ_ONLY" | "SUSPENDED";

export interface ClientRecord {
  id: string;
  slug: string;
  name: string;
  type: ClientType;
  status: ClientStatus;
  plan: string;
  renewalDate: IsoDate | null;
  noticeDays: number;
  dbName: string;
  schemaVersion: string | null;
  version: number;
  createdAt: Date;
}

export interface ClientWithSecret extends ClientRecord {
  dbUrlEncrypted: string;
}

export interface ClientDomainRecord {
  id: string;
  clientId: string;
  hostname: string;
  isPrimary: boolean;
}

export interface ModuleSwitch {
  moduleKey: string;
  enabled: boolean;
}

export interface MembershipRecord {
  id: string;
  userId: string;
  clientId: string;
  status: "ACTIVE" | "DISABLED";
  isOwner: boolean;
}

export interface PlatformUser {
  id: string;
  name: string;
  email: string;
  platformRole: "SUPER_ADMIN" | "SUPPORT" | null;
  twoFactorEnabled: boolean;
  locale: string;
}

export interface SupportGrantRecord {
  id: string;
  clientId: string;
  supportUserId: string;
  reason: string;
  requestedAt: Date;
  approvedByUserId: string | null;
  approvedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
}

export type AccessMode = "FULL" | "NOTICE" | "READ_ONLY";

export interface AccessInfo {
  mode: AccessMode;
  /** Days left before read-only (NOTICE only). */
  daysLeft?: number;
  readOnlyFrom?: IsoDate;
}

/**
 * An expired plan gives a notice period, then the client becomes read-only.
 * Patient data is never locked or deleted for non-payment; export always works.
 */
export function accessModeFor(client: Pick<ClientRecord, "status" | "renewalDate" | "noticeDays">, today: IsoDate): AccessInfo {
  if (client.status === "READ_ONLY" || client.status === "SUSPENDED") return { mode: "READ_ONLY" };
  if (!client.renewalDate || today <= client.renewalDate) return { mode: "FULL" };
  const readOnlyFrom = addDays(client.renewalDate, client.noticeDays + 1);
  if (today < readOnlyFrom) {
    const daysLeft = Math.round((Date.parse(readOnlyFrom) - Date.parse(today)) / 86_400_000);
    return { mode: "NOTICE", daysLeft, readOnlyFrom };
  }
  return { mode: "READ_ONLY", readOnlyFrom };
}

export interface ClientSummary extends ClientRecord {
  primaryHost: string | null;
  enabledModules: ModuleKey[];
}
