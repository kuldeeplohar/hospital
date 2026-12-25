import { createControlRepositories } from "@/modules/platform/repositories/control.prisma.repository";
import { guardPage } from "@/shared/auth/page";
import { controlDb } from "@/shared/db/control";
import { formatIstDateTime } from "@/shared/dates";
import { env } from "@/shared/env";
import { getT } from "@/shared/i18n/server";
import { resolveProvider } from "@/shared/whatsapp";
import { Alert, Badge, PageHeader, Section, Table, Td, Th } from "@/shared/ui/display";
import { InboxItem, OutboxRetry, RelayNow, RotateWebhook, WhatsAppSettingsForm } from "./whatsapp-client";
import { TestPhone } from "./test-phone";

export default async function WhatsAppPage() {
  const g = await guardPage({ permission: "whatsapp.view" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { t, locale } = await getT();
  const [settings, outbox, takeovers] = await Promise.all([ctx.services.whatsappSettings(), ctx.services.messaging.list(undefined, 50), ctx.services.inbound.takeoverList()]);
  const resolved = await resolveProvider(ctx.tenant.client.id, ctx.services);
  const caps = resolved.provider?.capabilities() ?? null;
  const webhook = await createControlRepositories(controlDb()).webhooks.activeForClient(ctx.tenant.client.id);
  const proto = new URL(env().APP_URL).protocol;
  const canManage = ctx.permissions.has("whatsapp.manage") && ctx.tenant.access.mode !== "READ_ONLY";
  const writable = ctx.tenant.access.mode !== "READ_ONLY";
  const failed = outbox.filter((m) => m.status === "FAILED");
  return (
    <>
      <PageHeader title={t("wa.title")} description={`${t("wa.provider")}: ${t(`wa.providers.${settings.provider}`)}`} actions={canManage ? <RelayNow /> : null} />
      {!resolved.provider ? (
        <Alert tone="warning" className="mb-4" title={t("wa.notSending")}>{t(`wa.reasons.${resolved.reason}`)}</Alert>
      ) : null}
      {caps && !caps.inbound ? <Alert tone="warning" className="mb-4">{t("wa.noInbound")}</Alert> : null}
      {caps && !caps.buttons ? <Alert tone="info" className="mb-4">{t("wa.noButtons")}</Alert> : null}
      {failed.length ? <Alert tone="danger" className="mb-4">{t("wa.failedCount", { count: failed.length })}</Alert> : null}
      <div className="grid gap-4 xl:grid-cols-[24rem_1fr]">
        {settings.provider === "mock" && canManage ? <Section title={t("wa.testPhone")}><TestPhone /></Section> : null}
        <div className="space-y-4">
          <Section title={t("wa.inbox")}>
            {takeovers.length === 0 ? <p className="text-sm text-muted-foreground">{t("common.none")}</p> : (
              <ul className="divide-y divide-border">{takeovers.map((c) => <InboxItem key={c.phone} phone={c.phone} lastAt={c.lastInboundAt ? formatIstDateTime(c.lastInboundAt, locale) : ""} canReply={ctx.permissions.has("whatsapp.takeover") && writable} />)}</ul>
            )}
          </Section>
          <Section title={t("wa.outbox")}>
            {outbox.length === 0 ? <p className="text-sm text-muted-foreground">{t("common.none")}</p> : (
              <Table>
                <thead><tr><Th>{t("common.time")}</Th><Th>{t("wa.kind")}</Th><Th>{t("common.phone")}</Th><Th>{t("common.status")}</Th><Th /></tr></thead>
                <tbody>
                  {outbox.map((m) => (
                    <tr key={m.id}>
                      <Td className="whitespace-nowrap text-sm">{formatIstDateTime(m.createdAt, locale)}</Td>
                      <Td className="text-sm">{m.templateKey ?? m.kind}</Td>
                      <Td className="text-sm tabular-nums">{m.toPhone.slice(0, 5)}xxxxx{m.toPhone.slice(-3)}</Td>
                      <Td><Badge tone={m.status === "SENT" ? "success" : m.status === "FAILED" ? "danger" : "info"}>{m.status}</Badge>{m.lastErrorCode ? <span className="ml-1 text-xs text-muted-foreground">{m.lastErrorCode}</span> : null}</Td>
                      <Td>{m.status === "FAILED" && canManage ? <OutboxRetry id={m.id} /> : null}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Section>
          {canManage ? (
            <Section title={t("settings.title")}>
              <div className="mb-4 rounded-md border border-border p-3 text-sm">
                <p className="font-semibold">{t("wa.webhookUrl")}</p>
                <p className="break-all font-mono">{webhook ? `${proto}//${ctx.meta.host}/api/webhooks/whatsapp/${webhook.key}` : t("wa.noWebhook")}</p>
                <RotateWebhook />
              </div>
              {caps ? (
                <p className="mb-3 text-sm text-muted-foreground">{t("wa.capabilities")}: {Object.entries(caps).filter(([, v]) => v === true).map(([k]) => k).join(", ")}</p>
              ) : null}
              <WhatsAppSettingsForm settings={settings} version={(await ctx.services.repos.settings.get("whatsapp"))?.version ?? 0} />
            </Section>
          ) : null}
        </div>
      </div>
    </>
  );
}
