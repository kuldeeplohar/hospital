import Link from "next/link";
import { guardPage } from "@/shared/auth/page";
import { formatIstDateTime } from "@/shared/dates";
import { formatPaise } from "@/shared/money";
import { getT } from "@/shared/i18n/server";
import { Badge, PageHeader, Section, Table, Td, Th } from "@/shared/ui/display";
import { NewLabOrder, RangeTools, TestForm } from "./lab-client";

export default async function LabPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const g = await guardPage({ permission: "lab.view" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { t, locale } = await getT();
  const sp = await searchParams;
  const status = ["ORDERED", "SAMPLE_COLLECTED", "RESULTED", "APPROVED"].includes(sp.status ?? "") ? sp.status : undefined;
  const [orders, tests] = await Promise.all([ctx.services.lab.list({ status, limit: 50 }), ctx.services.lab.tests()]);
  const patients = await ctx.services.repos.patients.findManyByIds([...new Set(orders.map((o) => o.patientId))]);
  const ranges = await Promise.all(tests.map(async (x) => ({ test: x, ranges: await ctx.services.lab.ranges(x.id) })));
  const can = (p: string) => ctx.permissions.has(p) && ctx.tenant.access.mode !== "READ_ONLY";
  return (
    <>
      <PageHeader title={t("menu.lab")} />
      {can("lab.order") ? <Section title={t("lab.newOrder")} className="mb-4"><NewLabOrder tests={tests.filter((x) => x.active).map((x) => ({ id: x.id, name: x.name, price: x.pricePaise }))} /></Section> : null}
      <Section title={t("lab.orders")} className="mb-4">
        <div className="mb-2 flex flex-wrap gap-2 text-sm">
          {["", "ORDERED", "SAMPLE_COLLECTED", "RESULTED", "APPROVED"].map((s) => <Link key={s} href={s ? `/lab?status=${s}` : "/lab"} className={`rounded-full border px-3 py-1 ${status === s || (!status && !s) ? "bg-accent-soft font-semibold" : ""}`}>{s ? t(`lab.status.${s}`) : t("common.all")}</Link>)}
        </div>
        <Table>
          <thead><tr><Th>{t("bill.number")}</Th><Th>{t("appt.patient")}</Th><Th>{t("lab.tests")}</Th><Th>{t("common.status")}</Th><Th>{t("common.time")}</Th></tr></thead>
          <tbody>
            {orders.map((o) => {
              const p = patients.find((x) => x.id === o.patientId);
              return (
                <tr key={o.id}>
                  <Td><Link className="font-mono text-accent underline-offset-4 hover:underline" href={`/lab/${o.id}`}>{o.number}</Link></Td>
                  <Td>{p?.name} <span className="font-mono text-sm text-muted-foreground">{p?.uhid}</span></Td>
                  <Td>{o.testCount}</Td>
                  <Td><Badge tone={o.status === "APPROVED" ? "success" : "info"}>{t(`lab.status.${o.status}`)}</Badge></Td>
                  <Td className="text-sm">{formatIstDateTime(o.createdAt, locale)}</Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </Section>
      <Section title={t("lab.catalogue")}>
        <ul className="mb-4 divide-y divide-border">
          {ranges.map(({ test, ranges: rs }) => (
            <li key={test.id} className="py-2 text-sm">
              <p><strong>{test.name}</strong> <span className="font-mono">{test.code}</span> · {test.sampleType} · {test.valueType}{test.unit ? ` (${test.unit})` : ""} · {formatPaise(test.pricePaise)}</p>
              {test.valueType === "NUMBER" ? <RangeTools testId={test.id} ranges={rs.map((r) => ({ id: r.id, text: `${r.gender ?? t("common.all")} ${r.minAgeYears}-${r.maxAgeYears}y: ${r.low ?? "?"}–${r.high ?? "?"} (critical ${r.criticalLow ?? "-"} / ${r.criticalHigh ?? "-"})`, approved: !!r.approvedBy }))} canEdit={can("lab.catalogue")} canApprove={can("lab.approve")} /> : null}
            </li>
          ))}
        </ul>
        {can("lab.catalogue") ? <TestForm /> : null}
      </Section>
    </>
  );
}
