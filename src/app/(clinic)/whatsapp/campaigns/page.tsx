import Link from "next/link";
import { guardPage } from "@/shared/auth/page";
import { formatIstDateTime } from "@/shared/dates";
import { getT } from "@/shared/i18n/server";
import { formatPaise } from "@/shared/money";
import { resolveProvider } from "@/shared/whatsapp";
import { Alert, Badge, PageHeader, Section, Table, Td, Th } from "@/shared/ui/display";
import { campaignTone } from "./tone";
import { NewCampaignForm } from "./campaign-client";

export default async function CampaignsPage() {
  const g = await guardPage({ permission: "whatsapp.manage" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { t, locale } = await getT();
  const [campaigns, resolved, price] = await Promise.all([ctx.services.campaigns.list(50), resolveProvider(ctx.tenant.client.id, ctx.services), ctx.services.campaigns.lastUnitPrice()]);
  const visible = ctx.actor.branchScoped ? campaigns.filter((c) => !c.branchId || c.branchId === ctx.actor.branchId) : campaigns;
  const writable = ctx.tenant.access.mode !== "READ_ONLY";
  const canBroadcast = !!resolved.provider?.capabilities().broadcast;
  return (
    <>
      <PageHeader title={t("wa.campaigns.title")} description={t("wa.campaigns.description")} actions={<Link href="/whatsapp" className="inline-flex min-h-11 items-center rounded-md border border-border px-3 text-sm font-medium hover:bg-muted">{t("wa.title")}</Link>} />
      <Alert tone="info" className="mb-4">{t("wa.campaigns.consentRule")}</Alert>
      {!resolved.provider ? <Alert tone="warning" className="mb-4" title={t("wa.notSending")}>{t(`wa.reasons.${resolved.reason}`)}</Alert> : null}
      {price !== null ? <p className="mb-4 text-sm text-muted-foreground">{t("wa.campaigns.lastPrice", { price: `₹${(price / 10_000).toFixed(4)}` })}</p> : null}
      <div className="grid gap-4 xl:grid-cols-[28rem_1fr]">
        {writable && canBroadcast ? (
          <Section title={t("wa.campaigns.new")}>
            <NewCampaignForm branches={ctx.actor.branchScoped ? [] : ctx.branches.map((b) => ({ id: b.id, name: b.name }))} />
          </Section>
        ) : null}
        <Section title={t("wa.campaigns.list")}>
          {visible.length === 0 ? <p className="text-sm text-muted-foreground">{t("common.none")}</p> : (
            <Table>
              <thead><tr><Th>{t("common.name")}</Th><Th>{t("wa.campaigns.template")}</Th><Th>{t("common.status")}</Th><Th>{t("wa.campaigns.recipients")}</Th><Th>{t("wa.campaigns.queued")}</Th><Th>{t("wa.campaigns.cost")}</Th><Th>{t("common.time")}</Th></tr></thead>
              <tbody>
                {visible.map((c) => (
                  <tr key={c.id}>
                    <Td><Link className="font-medium underline" href={`/whatsapp/campaigns/${c.id}`}>{c.name}</Link></Td>
                    <Td className="text-sm">{c.templateName} · {c.templateLanguage}</Td>
                    <Td><Badge tone={campaignTone(c.status)}>{t(`wa.campaigns.status.${c.status}`)}</Badge></Td>
                    <Td className="tabular-nums">{c.recipientCount}</Td>
                    <Td className="tabular-nums">{c.queuedCount}{c.unqueuedCount ? ` (+${c.unqueuedCount} ${t("wa.campaigns.notQueuedShort")})` : ""}</Td>
                    <Td className="tabular-nums">{formatPaise(Math.round(c.costCentiPaise / 100))}</Td>
                    <Td className="whitespace-nowrap text-sm">{formatIstDateTime(c.scheduledAt ?? c.createdAt, locale)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Section>
      </div>
    </>
  );
}
