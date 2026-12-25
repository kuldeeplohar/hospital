import { guardPage } from "@/shared/auth/page";
import { isIsoDate, istDate, formatIstDateTime } from "@/shared/dates";
import { formatPaise } from "@/shared/money";
import { getT } from "@/shared/i18n/server";
import { PageHeader, Section, Stat, Table, Td, Th } from "@/shared/ui/display";
import { Input, Select } from "@/shared/ui/form-controls";
import { Button } from "@/shared/ui/button";
import { CloseCashForm } from "./close-cash-form";

export default async function CashClosingPage({ searchParams }: { searchParams: Promise<{ date?: string; counter?: string }> }) {
  const g = await guardPage({ permission: "cash.close" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { t, locale } = await getT();
  const sp = await searchParams;
  const date = sp.date && isIsoDate(sp.date) && sp.date <= istDate() ? sp.date : istDate();
  const counters = (await ctx.services.settings.get("billing")).counters;
  const counter = sp.counter && counters.includes(sp.counter) ? sp.counter : (counters[0] ?? "MAIN");
  const [summary, closings] = await Promise.all([ctx.services.billing.cashSummary(date, counter), ctx.services.billing.cashClosings(date)]);
  const closed = closings.find((c) => c.counter === counter);
  return (
    <>
      <PageHeader title={t("bill.cashClosing")} />
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <div><label htmlFor="date" className="mb-1 block text-sm font-semibold">{t("common.date")}</label><Input id="date" name="date" type="date" defaultValue={date} max={istDate()} className="w-auto" /></div>
        <div><label htmlFor="counter" className="mb-1 block text-sm font-semibold">{t("bill.counter")}</label><Select id="counter" name="counter" defaultValue={counter} className="w-auto">{counters.map((c) => <option key={c}>{c}</option>)}</Select></div>
        <Button type="submit" variant="secondary">{t("common.search")}</Button>
      </form>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t("bill.systemCash")} value={formatPaise(summary.systemCash)} />
        {Object.entries(summary.byMode).map(([mode, amount]) => <Stat key={mode} label={mode.startsWith("REFUND_") ? `${t("bill.refund")} ${t(`bill.modes.${mode.slice(7)}`)}` : t(`bill.modes.${mode}`)} value={formatPaise(amount)} />)}
      </div>
      <Section>
        {closed ? (
          <Table>
            <thead><tr><Th>{t("bill.systemCash")}</Th><Th>{t("bill.countedCash")}</Th><Th>{t("bill.difference")}</Th><Th>{t("common.reason")}</Th><Th>{t("common.time")}</Th></tr></thead>
            <tbody><tr><Td>{formatPaise(closed.systemCashPaise)}</Td><Td>{formatPaise(closed.countedCashPaise)}</Td><Td>{formatPaise(closed.differencePaise)}</Td><Td>{closed.reason}</Td><Td>{formatIstDateTime(closed.createdAt, locale)}</Td></tr></tbody>
          </Table>
        ) : ctx.tenant.access.mode !== "READ_ONLY" ? <CloseCashForm date={date} counter={counter} /> : null}
      </Section>
    </>
  );
}
