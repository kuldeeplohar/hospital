import { guardPage } from "@/shared/auth/page";
import { formatDate, formatIstDateTime } from "@/shared/dates";
import { formatPaise } from "@/shared/money";
import { getT } from "@/shared/i18n/server";
import { Alert, Badge, PageHeader, Section, Table, Td, Th } from "@/shared/ui/display";
import { ItemForm, PurchaseForm, SaleForm, StockRowActions, SupplierForm } from "./pharmacy-client";

export default async function PharmacyPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const g = await guardPage({ permission: "pharmacy.view" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { t, locale } = await getT();
  const sp = await searchParams;
  const q = sp.q?.slice(0, 60);
  const [stock, alerts, suppliers, sales] = await Promise.all([ctx.services.pharmacy.stock({ q }), ctx.services.pharmacy.alerts(ctx.actor.branchId), ctx.services.pharmacy.suppliers(), ctx.services.pharmacy.recentSales(15)]);
  const can = (p: string) => ctx.permissions.has(p) && ctx.tenant.access.mode !== "READ_ONLY";
  return (
    <>
      <PageHeader title={t("menu.pharmacy")} />
      {alerts.expiring.length ? <Alert tone="warning" className="mb-2" title={t("ph.expiring")}>{alerts.expiring.map((s) => `${s.name} (${s.nearestExpiry ? formatDate(s.nearestExpiry, locale) : ""})`).join(", ")}</Alert> : null}
      {alerts.lowStock.length ? <Alert tone="warning" className="mb-4" title={t("ph.lowStock")}>{alerts.lowStock.map((s) => `${s.name}: ${s.totalQuantity}`).join(", ")}</Alert> : null}
      {can("pharmacy.sell") ? <Section title={t("ph.sell")} className="mb-4"><SaleForm /></Section> : null}
      <Section title={t("ph.stock")} className="mb-4">
        <form className="mb-3 flex max-w-md gap-2"><input name="q" defaultValue={q} placeholder={t("common.search")} aria-label={t("common.search")} className="min-h-11 flex-1 rounded-md border border-input px-3" /></form>
        <Table>
          <thead><tr><Th>{t("bill.code")}</Th><Th>{t("common.name")}</Th><Th className="text-right">{t("ph.qty")}</Th><Th>{t("ph.nearestExpiry")}</Th><Th /></tr></thead>
          <tbody>
            {stock.map((s) => (
              <tr key={s.id}>
                <Td className="font-mono text-sm">{s.code}</Td>
                <Td>{s.name} {s.strength ? <span className="text-sm text-muted-foreground">{s.strength}</span> : null} {s.rxOnly ? <Badge tone="info">Rx</Badge> : null} {s.kind === "GENERAL" ? <Badge>{t("ph.general")}</Badge> : null}</Td>
                <Td className="text-right tabular-nums">{s.totalQuantity} {s.reorderLevel > 0 && s.totalQuantity <= s.reorderLevel ? <Badge tone="warning">{t("ph.low")}</Badge> : null}</Td>
                <Td className="text-sm">{s.nearestExpiry ? formatDate(s.nearestExpiry, locale) : "—"}</Td>
                <Td><StockRowActions itemId={s.id} canAdjust={can("pharmacy.stock.adjust")} /></Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Section>
      <div className="grid gap-4 xl:grid-cols-2">
        {can("pharmacy.purchase") ? <Section title={t("ph.purchase")}><PurchaseForm suppliers={suppliers} items={stock.map((s) => ({ id: s.id, name: s.name }))} /></Section> : null}
        <div className="space-y-4">
          {can("pharmacy.stock.adjust") ? <Section title={t("ph.newItem")}><ItemForm /></Section> : null}
          {can("supplier.manage") ? <Section title={t("ph.newSupplier")}><SupplierForm /></Section> : null}
        </div>
      </div>
      <Section title={t("ph.recentSales")} className="mt-4">
        <ul className="divide-y divide-border text-sm">{sales.map((s) => <li key={s.id} className="flex justify-between py-1"><span className="font-mono">{s.number}</span><span>{formatIstDateTime(s.createdAt, locale)}</span><span className="tabular-nums">{formatPaise(s.totalPaise)}</span></li>)}</ul>
      </Section>
    </>
  );
}
