import { guardPage } from "@/shared/auth/page";
import { addDays, isIsoDate, istDate } from "@/shared/dates";
import { formatPaise } from "@/shared/money";
import { getT } from "@/shared/i18n/server";
import { Button } from "@/shared/ui/button";
import { PageHeader, Section, Stat, Table, Td, Th } from "@/shared/ui/display";
import { Input } from "@/shared/ui/form-controls";
import { ExpenseForm, VendorPayForm } from "./accounts-client";

export default async function AccountsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const g = await guardPage({ permission: "accounts.view" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { t } = await getT();
  const sp = await searchParams;
  const to = sp.to && isIsoDate(sp.to) ? sp.to : istDate();
  const from = sp.from && isIsoDate(sp.from) ? sp.from : addDays(to, -29);
  const [report, suppliers] = await Promise.all([ctx.services.accounts.profit(from, to), ctx.services.pharmacy.suppliers()]);
  const can = (p: string) => ctx.permissions.has(p) && ctx.tenant.access.mode !== "READ_ONLY";
  return (
    <>
      <PageHeader title={t("menu.accounts")} />
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <div><label htmlFor="from" className="mb-1 block text-sm font-semibold">{t("doctor.from")}</label><Input id="from" name="from" type="date" defaultValue={from} className="w-auto" /></div>
        <div><label htmlFor="to" className="mb-1 block text-sm font-semibold">{t("doctor.to")}</label><Input id="to" name="to" type="date" defaultValue={to} className="w-auto" /></div>
        <Button type="submit" variant="secondary">{t("common.search")}</Button>
      </form>
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label={t("acc.income")} value={formatPaise(report.incomeTotal)} hint={report.incomeByType.map((x) => `${x.type} ${formatPaise(x.amountPaise)}`).join(" · ")} />
        <Stat label={t("acc.expenses")} value={formatPaise(report.expenseTotal)} hint={report.expensesByType.map((x) => `${x.type} ${formatPaise(x.amountPaise)}`).join(" · ")} />
        <Stat label={t("acc.profit")} value={formatPaise(report.profit)} />
      </div>
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        {can("expense.manage") ? <Section title={t("acc.addExpense")}><ExpenseForm /></Section> : null}
        {can("vendor.pay") && suppliers.length ? <Section title={t("acc.payVendor")}><VendorPayForm suppliers={suppliers} /></Section> : null}
      </div>
      <Section title={t("acc.sourceEntries")}>
        <Table>
          <thead><tr><Th>{t("common.date")}</Th><Th>{t("acc.source")}</Th><Th>{t("bill.description")}</Th><Th className="text-right">{t("common.amount")}</Th></tr></thead>
          <tbody>
            {[...report.income.map((l) => ({ ...l, sign: 1 })), ...report.expenses.map((l) => ({ ...l, sign: -1 }))].sort((a, b) => a.date.localeCompare(b.date)).map((l) => (
              <tr key={`${l.sourceType}-${l.sourceId}`}><Td className="whitespace-nowrap text-sm">{l.date}</Td><Td className="text-sm">{l.sourceType}</Td><Td className="text-sm">{l.label}</Td><Td className={`text-right tabular-nums ${l.sign < 0 ? "text-danger" : ""}`}>{l.sign < 0 ? "-" : ""}{formatPaise(l.amountPaise)}</Td></tr>
            ))}
          </tbody>
        </Table>
      </Section>
    </>
  );
}
