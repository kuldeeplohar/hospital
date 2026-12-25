import type { Actor } from "@/modules/core/domain/types";
import type { TenantContainer } from "@/shared/container";

export interface TenantJobContext {
  clientId: string;
  clientSlug: string;
  services: TenantContainer;
  actor: Actor;
  now: Date;
}

export type TenantJobHandler = (ctx: TenantJobContext, data: Record<string, unknown>) => Promise<void>;

/** Per-client job handlers. Each job name must belong to a module in the registry. */
export const tenantHandlers: Record<string, TenantJobHandler> = {
  "appointments.expire-holds": async ({ services, now }) => {
    await services.appointments.expireHolds(now);
  },
  "appointments.mark-no-show": async ({ services, actor, now }) => {
    const opts = await services.settings.get("opd.options");
    await services.appointments.markNoShows(actor, opts.noShowAfterMinutes, now);
  },
  "platform.cleanup": async ({ services, now }) => {
    await services.repos.idempotency.deleteOlderThan(new Date(now.getTime() - 7 * 86_400_000));
  },
};

/** Cron schedules (Asia/Kolkata). The scheduler fans each run out to every client with the module on. */
export const schedules: { job: string; cron: string }[] = [
  { job: "platform.cleanup", cron: "15 3 * * *" },
  { job: "appointments.expire-holds", cron: "* * * * *" },
  { job: "appointments.mark-no-show", cron: "*/30 * * * *" },
];
