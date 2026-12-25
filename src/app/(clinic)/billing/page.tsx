import Link from "next/link";
import { guardPage } from "@/shared/auth/page";
import { istDate } from "@/shared/dates";
import { formatPaise } from "@/shared/money";
import { getT } from "@/shared/i18n/server";
import { Badge, PageHeader, Section, Table, Td, Th } from "@/shared/ui/display";
import { Button } from "@/shared/ui/button";
import { StateView } from "@/shared/ui/states";

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ view?: string; cursor?: string }> }) {
  const g = await guardPage({ permission: "invoice.view" });
  if (!g.ok) return g.element;
  const { t } = await getT();
  const sp = await searchParams;
  const dues = sp.view === "dues";
  const page = await g.ctx.services.billing.listInvoices({ withDues: dues, businessDate: dues ? undefined : istDate(), cursor: sp.cursor, limit: 50, branchId: g.ctx.actor.branchId });
  return (
    <>
      <PageHeader
        title={t("bill.title")}
        actions={<>
          <Button asChild variant={dues ? "secondary" : "primary"}><Link href="/billing">{t("bill.today")}</Link></Button>
          <Button asChild variant={dues ? "primary" : "secondary"}><Link href="/billing?view=dues">{t("bill.dues")}</Link></Button>
          {g.ctx.permissions.has("service.manage") ? <Button asChild variant="secondary"><Link href="/settings/billing">{t("bill.catalogue")}</Link></Button> : null}
        </>}
      />
      <Section>
        {page.items.length === 0 ? <StateView kind="empty" /> : (
          <Table>
            <thead><tr><Th>{t("bill.number")}</Th><Th>{t("appt.patient")}</Th><Th className="text-right">{t("bill.total")}</Th><Th className="text-right">{t("bill.due")}</Th><Th>{t("common.status")}</Th></tr></thead>
            <tbody>
              {page.items.map((i) => (
                <tr key={i.id}>
                  <Td><Link className="font-mono text-accent underline-offset-4 hover:underline" href={`/billing/${i.id}`}>{i.number ?? t("bill.draft")}</Link></Td>
                  <Td>{i.patientName} <span className="font-mono text-sm text-muted-foreground">{i.patientUhid}</span></Td>
                  <Td className="text-right tabular-nums">{formatPaise(i.totalPaise)}</Td>
                  <Td className="text-right tabular-nums">{formatPaise(i.duePaise)}</Td>
                  <Td><Badge tone={i.status === "FINAL" ? (i.duePaise > 0 ? "warning" : "success") : "info"}>{i.status === "FINAL" ? t("bill.final") : t("bill.draft")}</Badge></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Section>
    </>
  );
}
