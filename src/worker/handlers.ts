import type { Actor } from "@/modules/core/domain/types";
import type { TenantContainer } from "@/shared/container";
import { addDays, istDate } from "@/shared/dates";
import { resolveProvider } from "@/shared/whatsapp";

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
  "whatsapp.process-inbound": async ({ services, actor, now }, data) => {
    const ids = typeof data.inboundId === "string" ? [data.inboundId] : await services.inbound.pending(100);
    for (const id of ids) await services.inbound.process(actor, id, now);
  },
  "whatsapp.relay-outbox": async ({ clientId, services, now }) => {
    const resolved = await resolveProvider(clientId, services);
    await services.messaging.relay(resolved.provider, now);
  },
  "whatsapp.campaigns": async ({ clientId, services, now }) => {
    const resolved = await resolveProvider(clientId, services);
    await services.campaigns.processDue(resolved.provider, now);
  },
  "whatsapp.reminders": async ({ services, now }) => {
    const list = await services.appointments.upcomingBetween(new Date(now.getTime() + 20 * 3_600_000), new Date(now.getTime() + 24 * 3_600_000));
    for (const a of list) await services.uow.run((r) => services.notifiers.reminder(r, a));
  },
  "whatsapp.follow-ups": async ({ services, now }) => {
    const tomorrow = addDays(istDate(now), 1);
    for (const rx of await services.prescriptions.followUpsOn(tomorrow)) await services.uow.run((r) => services.notifiers.followUp(r, rx));
  },
  "leads.review-requests": async ({ services, now }) => {
    await services.leads.sendReviewRequests(addDays(istDate(now), -1));
  },
  "ipd.daily-charges": async ({ services, actor, now }) => {
    await services.ipd.dailyCharges(actor, now);
  },
  "store.equipment-service-due": async ({ services, actor, now }) => {
    await services.store.flagServiceDue(actor, istDate(now));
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
  { job: "whatsapp.process-inbound", cron: "* * * * *" },
  { job: "whatsapp.relay-outbox", cron: "* * * * *" },
  { job: "whatsapp.campaigns", cron: "* * * * *" },
  { job: "whatsapp.reminders", cron: "5 * * * *" },
  { job: "whatsapp.follow-ups", cron: "0 9 * * *" },
  { job: "leads.review-requests", cron: "0 11 * * *" },
  { job: "ipd.daily-charges", cron: "10 0 * * *" },
  { job: "store.equipment-service-due", cron: "30 6 * * *" },
];
