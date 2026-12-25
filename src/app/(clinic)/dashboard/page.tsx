import Link from "next/link";
import { MODULES } from "@/modules/registry";
import { guardPage } from "@/shared/auth/page";
import { formatPaise } from "@/shared/money";
import { getT } from "@/shared/i18n/server";
import { AutoRefresh } from "@/shared/ui/auto-refresh";
import { Badge, PageHeader, Section, Stat } from "@/shared/ui/display";

/** Owner view: today's patients, collection, dues and no-shows — readable on a phone. */
export default async function DashboardPage() {
  const g = await guardPage();
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { t } = await getT();
  const canReports = ctx.permissions.has("report.view") && ctx.tenant.modules.has("reports");
  const canMoney = ctx.permissions.has("report.financial") || ctx.permissions.has("invoice.view");
  const s = canReports ? await ctx.services.reports.today() : null;
  const appts = s ? Object.values(s.appointments).reduce((a, b) => a + b, 0) : 0;
  return (
    <>
      <AutoRefresh seconds={60} />
      <PageHeader title={t("menu.dashboard")} description={`${ctx.tenant.client.name} · ${t(`clientTypes.${ctx.tenant.client.type}`)}`} />
      {s ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label={t("dash.patientsToday")} value={s.encounters} hint={`${t("dash.waiting")}: ${s.waiting}`} />
          <Stat label={t("dash.appointments")} value={appts} hint={`${t("appt.status.COMPLETED")}: ${s.appointments.COMPLETED ?? 0}`} />
          {canMoney ? <Stat label={t("dash.collection")} value={formatPaise(s.collectionPaise - s.refundsPaise)} hint={Object.entries(s.byMode).map(([m, v]) => `${t(`bill.modes.${m}`)} ${formatPaise(v)}`).join(" · ") || undefined} /> : null}
          {canMoney ? <Stat label={t("dash.dues")} value={formatPaise(s.duesPaise)} /> : null}
          <Stat label={t("dash.noShows")} value={s.appointments.NO_SHOW ?? 0} />
          <Stat label={t("dash.newPatients")} value={s.newPatients} />
        </div>
      ) : null}
      {canReports ? <p className="mt-3"><Link className="text-accent underline" href="/reports">{t("menu.reports")} →</Link></p> : null}
      <Section title={t("admin.modules")} className="mt-6">
        <ul className="flex flex-wrap gap-2">
          {MODULES.filter((m) => ctx.tenant.modules.has(m.key as never)).map((m) => <li key={m.key}><Badge tone="accent">{m.number}. {t(m.nameKey)}</Badge></li>)}
        </ul>
      </Section>
    </>
  );
}
