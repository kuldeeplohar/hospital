import { guardPage } from "@/shared/auth/page";
import { formatPaise } from "@/shared/money";
import { getT } from "@/shared/i18n/server";
import { Alert, Badge, PageHeader, Section, Table, Td, Th } from "@/shared/ui/display";
import { ServiceForm, TaxRateForm } from "./catalogue-forms";

export default async function BillingSettingsPage() {
  const g = await guardPage({ permission: "service.manage" });
  if (!g.ok) return g.element;
  const { t } = await getT();
  const [items, rates] = await Promise.all([g.ctx.services.billing.serviceItems(), g.ctx.services.billing.taxRates()]);
  const canTax = g.ctx.permissions.has("tax.manage");
  return (
    <>
      <PageHeader title={t("bill.catalogue")} />
      <Alert tone="info" className="mb-4">{t("bill.taxNote")}</Alert>
      <Section title={t("bill.catalogue")}>
        <Table className="mb-4">
          <thead><tr><Th>{t("bill.code")}</Th><Th>{t("common.name")}</Th><Th>{t("bill.price")}</Th><Th>{t("bill.hsnSac")}</Th><Th>{t("bill.taxRate")}</Th><Th>{t("common.status")}</Th></tr></thead>
          <tbody>
            {items.map((s) => (
              <tr key={s.id}>
                <Td className="font-mono">{s.code}</Td><Td>{s.name}</Td><Td className="tabular-nums">{formatPaise(s.pricePaise)}</Td><Td>{s.hsnSac ?? "—"}</Td>
                <Td>{s.taxExempt ? t("bill.taxExempt") : (rates.find((r) => r.id === s.taxRateId)?.name ?? "—")}</Td>
                <Td><Badge tone={s.active ? "success" : "neutral"}>{s.active ? t("common.active") : t("common.inactive")}</Badge></Td>
              </tr>
            ))}
          </tbody>
        </Table>
        <ServiceForm rates={rates.filter((r) => r.active)} />
      </Section>
      <Section title={t("bill.taxRates")} className="mt-4">
        <ul className="mb-3 text-sm">{rates.map((r) => <li key={r.id}>{r.name} — {r.rateBp / 100}%</li>)}</ul>
        {canTax ? <TaxRateForm /> : null}
      </Section>
    </>
  );
}
