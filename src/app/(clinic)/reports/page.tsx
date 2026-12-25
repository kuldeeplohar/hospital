import { guardPage } from "@/shared/auth/page";
import { addDays, isIsoDate, istDate } from "@/shared/dates";
import { formatPaise } from "@/shared/money";
import { getT } from "@/shared/i18n/server";
import { Button } from "@/shared/ui/button";
import { PageHeader, Section, Stat, Table, Td, Th } from "@/shared/ui/display";
import { Input } from "@/shared/ui/form-controls";
import { StateView } from "@/shared/ui/states";
import { CollectionChart } from "./charts";

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const g = await guardPage({ permission: "report.view" });
  if (!g.ok) return g.element;
  const { t } = await getT();
  const sp = await searchParams;
  const to = sp.to && isIsoDate(sp.to) ? sp.to : istDate();
  const from = sp.from && isIsoDate(sp.from) ? sp.from : addDays(to, -29);
  let data;
  try {
    data = await g.ctx.services.reports.range(from, to);
  } catch {
    return <StateView kind="error" body={t("v.report.rangeTooLong")} />;
  }
  const money = g.ctx.permissions.has("report.financial");
  const total = data.byDay.reduce((a, d) => a + d.paymentsPaise - d.refundsPaise, 0);
  return (
    <>
      <PageHeader title={t("menu.reports")} actions={<Button asChild variant="secondary"><a href={`/api/reports?from=${from}&to=${to}`}>{t("report.csv")}</a></Button>} />
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <div><label htmlFor="from" className="mb-1 block text-sm font-semibold">{t("doctor.from")}</label><Input id="from" name="from" type="date" defaultValue={from} className="w-auto" /></div>
        <div><label htmlFor="to" className="mb-1 block text-sm font-semibold">{t("doctor.to")}</label><Input id="to" name="to" type="date" defaultValue={to} className="w-auto" /></div>
        <Button type="submit" variant="secondary">{t("common.search")}</Button>
      </form>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {money ? <Stat label={t("dash.collection")} value={formatPaise(total)} /> : null}
        <Stat label={t("dash.newPatients")} value={data.patients.newPatients} />
        <Stat label={t("report.returning")} value={data.patients.returningPatients} />
        <Stat label={t("dash.noShows")} value={data.noShows.reduce((a, d) => a + d.count, 0)} />
      </div>
      {money ? (
        <Section title={t("report.collection")} className="mb-4">
          <CollectionChart data={data.byDay.map((d) => ({ day: d.day.slice(5), amount: (d.paymentsPaise - d.refundsPaise) / 100 }))} label={t("dash.collection")} />
          <ul className="mt-2 flex flex-wrap gap-4 text-sm">{data.byMode.map((m) => <li key={m.mode}>{t(`bill.modes.${m.mode}`)}: {formatPaise(m.amountPaise)}</li>)}</ul>
        </Section>
      ) : null}
      <Section title={t("report.doctorWise")}>
        <Table>
          <thead><tr><Th>{t("appt.doctor")}</Th><Th className="text-right">{t("report.visits")}</Th>{money ? <Th className="text-right">{t("report.billed")}</Th> : null}</tr></thead>
          <tbody>{data.doctors.map((d) => <tr key={d.doctorId}><Td>{d.doctorName}</Td><Td className="text-right tabular-nums">{d.visits}</Td>{money ? <Td className="text-right tabular-nums">{formatPaise(d.billedPaise)}</Td> : null}</tr>)}</tbody>
        </Table>
      </Section>
    </>
  );
}
