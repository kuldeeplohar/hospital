import Link from "next/link";
import { guardPage } from "@/shared/auth/page";
import { formatIstDateTime } from "@/shared/dates";
import { NotFoundError } from "@/shared/errors";
import { getT } from "@/shared/i18n/server";
import { formatPaise } from "@/shared/money";
import { Badge, PageHeader, Section, Table, Td, Th } from "@/shared/ui/display";
import { notFound } from "next/navigation";
import { BatchRetry, CampaignActions } from "../campaign-client";
import { campaignTone } from "../tone";

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const g = await guardPage({ permission: "whatsapp.manage" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { t, locale } = await getT();
  let data;
  try {
    data = await ctx.services.campaigns.get(ctx.actor, id);
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }
  const { campaign: c, batches } = data;
  const writable = ctx.tenant.access.mode !== "READ_ONLY";
  const text = c.templateBody.replace(/\{\{\s*(\d+)\s*\}\}/g, (_m, n: string) => c.bodyParams[Number(n) - 1] ?? "");
  return (
    <>
      <PageHeader title={c.name} description={`${c.templateName} · ${c.templateLanguage} · ${c.templateCategory}`} actions={<Link href="/whatsapp/campaigns" className="inline-flex min-h-11 items-center rounded-md border border-border px-3 text-sm font-medium hover:bg-muted">{t("wa.campaigns.title")}</Link>} />
      <div className="grid gap-4 xl:grid-cols-[28rem_1fr]">
        <Section title={t("wa.campaigns.summary")}>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt>{t("common.status")}</dt><dd><Badge tone={campaignTone(c.status)}>{t(`wa.campaigns.status.${c.status}`)}</Badge></dd>
            <dt>{t("wa.campaigns.audience")}</dt><dd>{c.audience.lastVisitMonths ? t("wa.campaigns.visitedWithin", { months: c.audience.lastVisitMonths }) : t("wa.campaigns.allConsented")}</dd>
            <dt>{t("wa.campaigns.scheduleDate")}</dt><dd>{c.scheduledAt ? formatIstDateTime(c.scheduledAt, locale) : t("wa.campaigns.immediately")}</dd>
            <dt>{t("wa.campaigns.recipients")}</dt><dd className="tabular-nums">{c.recipientCount}</dd>
            <dt>{t("wa.campaigns.queued")}</dt><dd className="tabular-nums">{c.queuedCount}</dd>
            <dt>{t("wa.campaigns.notQueued")}</dt><dd className="tabular-nums">{c.unqueuedCount}</dd>
            <dt>{t("wa.campaigns.skipped")}</dt><dd className="tabular-nums">{c.skippedCount}</dd>
            <dt>{t("wa.campaigns.cost")}</dt><dd className="tabular-nums">{formatPaise(Math.round(c.costCentiPaise / 100))}</dd>
          </dl>
          <p className="mt-3 rounded bg-muted p-2 text-sm">{text}</p>
          <p className="mt-2 text-xs text-muted-foreground">{t("wa.campaigns.queuedNote")}</p>
          {writable ? <div className="mt-3"><CampaignActions id={c.id} version={c.version} status={c.status} /></div> : null}
        </Section>
        <Section title={t("wa.campaigns.batches")}>
          {batches.length === 0 ? <p className="text-sm text-muted-foreground">{t("common.none")}</p> : (
            <Table>
              <thead><tr><Th>#</Th><Th>{t("common.status")}</Th><Th>{t("wa.campaigns.recipients")}</Th><Th>{t("wa.campaigns.queued")}</Th><Th>{t("wa.campaigns.cost")}</Th><Th>{t("wa.campaigns.reference")}</Th><Th /></tr></thead>
              <tbody>
                {batches.map((b) => (
                  <tr key={b.id}>
                    <Td className="tabular-nums">{b.batchNo}</Td>
                    <Td><Badge tone={campaignTone(b.status)}>{t(`wa.campaigns.batch.${b.status}`)}</Badge>{b.errorCode ? <span className="ml-1 text-xs text-muted-foreground">{b.errorCode}</span> : null}</Td>
                    <Td className="tabular-nums">{b.contactCount}</Td>
                    <Td className="tabular-nums">{b.queued ?? "—"}{b.unqueued ? ` / ${b.unqueued}` : ""}</Td>
                    <Td className="tabular-nums">{b.costCentiPaise !== null ? formatPaise(Math.round(b.costCentiPaise / 100)) : "—"}</Td>
                    <Td className="max-w-40 truncate font-mono text-xs">{b.providerRef ?? ""}</Td>
                    <Td>{writable && (b.status === "FAILED" || b.status === "UNCERTAIN") && c.status !== "CANCELLED" ? <BatchRetry id={b.id} /> : null}</Td>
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
