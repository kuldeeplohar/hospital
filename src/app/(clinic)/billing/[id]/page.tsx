import Link from "next/link";
import { notFound } from "next/navigation";
import { guardPage } from "@/shared/auth/page";
import { formatIstDateTime } from "@/shared/dates";
import { NotFoundError } from "@/shared/errors";
import { formatPaise } from "@/shared/money";
import { getT } from "@/shared/i18n/server";
import { Badge, PageHeader, Section, Table, Td, Th } from "@/shared/ui/display";
import { Button } from "@/shared/ui/button";
import { AddItem, CreditNoteForm, DiscountForm, FinalizeButton, PaymentForm, RefundForm, RemoveLine } from "./invoice-client";
import { NewClaimForm } from "../../insurance/insurance-client";

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const g = await guardPage({ permission: "invoice.view" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { t, locale } = await getT();
  let data;
  try {
    data = await ctx.services.billing.get(id);
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
  const { invoice, payments, refunds, credits } = data;
  if (ctx.actor.branchScoped && invoice.branchId !== ctx.actor.branchId) notFound();
  const patient = await ctx.services.patients.get(invoice.patientId);
  const ids = await ctx.services.patients.historyIds(patient.id);
  const [advance, services, charges] = await Promise.all([
    ctx.services.billing.advanceBalance(ids),
    invoice.status === "DRAFT" ? ctx.services.billing.serviceItems(true) : Promise.resolve([]),
    invoice.status === "DRAFT" ? ctx.services.repos.billing.chargesForInvoice(invoice.id) : Promise.resolve([]),
  ]);
  const writable = ctx.tenant.access.mode !== "READ_ONLY";
  const can = (p: string) => ctx.permissions.has(p) && writable;
  const counters = (await ctx.services.settings.get("billing")).counters;
  const insuranceOn = ctx.tenant.modules.has("insurance") && ctx.permissions.has("insurance.view") && invoice.status === "FINAL";
  const split = insuranceOn ? await ctx.services.insurance.dueSplit(invoice.id) : null;
  const patientDue = split ? split.patient : invoice.duePaise;
  const policies = insuranceOn ? await ctx.services.insurance.policies(patient.id) : [];
  const insurers = insuranceOn ? await ctx.services.insurance.insurers() : [];
  const preAuths = insuranceOn && invoice.encounterId ? await ctx.services.insurance.preAuths(invoice.encounterId) : [];
  const claimable = split ? Math.max(0, invoice.totalPaise - invoice.creditedPaise - split.claims.filter((c) => c.status !== "REJECTED" && c.status !== "CANCELLED").reduce((a, c) => a + (c.status === "SETTLED" ? c.settledPaise + c.tdsPaise : c.claimedPaise), 0)) : 0;
  return (
    <>
      <PageHeader
        title={<>{invoice.number ?? t("bill.draft")} <Badge tone={invoice.status === "FINAL" ? "success" : "info"}>{invoice.status === "FINAL" ? t("bill.final") : t("bill.draft")}</Badge></>}
        description={<><Link className="text-accent underline-offset-4 hover:underline" href={`/patients/${patient.id}`}>{patient.name}</Link> · {patient.uhid}</>}
        actions={<>
          <Button asChild variant="secondary"><a href={`/api/pdf/invoice/${invoice.id}?size=A4`} target="_blank" rel="noreferrer">{t("bill.printA4")}</a></Button>
          <Button asChild variant="secondary"><a href={`/api/pdf/invoice/${invoice.id}?size=A5`} target="_blank" rel="noreferrer">{t("bill.printA5")}</a></Button>
        </>}
      />
      <div className="grid gap-4 xl:grid-cols-[1fr_24rem]">
        <Section title={t("bill.lines")}>
          {invoice.lines.length === 0 ? <p className="text-muted-foreground">{t("bill.noLines")}</p> : (
            <Table>
              <thead><tr><Th>{t("bill.description")}</Th><Th className="text-right">{t("bill.qty")}</Th><Th className="text-right">{t("bill.rate")}</Th><Th className="text-right">{t("bill.discount")}</Th><Th className="text-right">{t("bill.tax")}</Th><Th className="text-right">{t("bill.amount")}</Th>{invoice.status === "DRAFT" ? <Th /> : null}</tr></thead>
              <tbody>
                {invoice.lines.map((l, i) => (
                  <tr key={l.id ?? i}>
                    <Td>{l.description}{l.hsnSac ? <span className="block text-xs text-muted-foreground">HSN/SAC {l.hsnSac}</span> : null}</Td>
                    <Td className="text-right tabular-nums">{l.quantity}</Td>
                    <Td className="text-right tabular-nums">{formatPaise(l.unitPricePaise)}</Td>
                    <Td className="text-right tabular-nums">{formatPaise(l.discountPaise)}</Td>
                    <Td className="text-right tabular-nums">{formatPaise(l.cgstPaise + l.sgstPaise + l.igstPaise)}{l.taxRateBp ? ` (${l.taxRateBp / 100}%)` : ""}</Td>
                    <Td className="text-right tabular-nums">{formatPaise(l.totalPaise)}</Td>
                    {invoice.status === "DRAFT" ? <Td>{can("invoice.create") && l.chargeId ? <RemoveLine invoiceId={invoice.id} chargeId={l.chargeId} /> : null}</Td> : null}
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          {invoice.status === "DRAFT" && can("invoice.create") ? (
            <div className="mt-4 space-y-4">
              <AddItem invoiceId={invoice.id} services={services.map((s) => ({ id: s.id, name: s.name, price: s.pricePaise }))} hasEncounter={!!invoice.encounterId} />
              {can("invoice.discount") ? <DiscountForm invoiceId={invoice.id} version={invoice.version} current={invoice.discountPaise} reason={invoice.discountReason ?? ""} buyerGstin={invoice.buyerGstin ?? ""} /> : null}
              {can("invoice.finalize") ? <FinalizeButton invoiceId={invoice.id} version={invoice.version} disabled={invoice.lines.length === 0} /> : null}
              {charges.length === 0 && invoice.lines.length === 0 ? null : null}
            </div>
          ) : null}
        </Section>
        <div className="space-y-4">
          <Section>
            <dl className="grid grid-cols-2 gap-y-1 tabular-nums">
              <dt>{t("bill.subtotal")}</dt><dd className="text-right">{formatPaise(invoice.subtotalPaise)}</dd>
              <dt>{t("bill.discount")}</dt><dd className="text-right">-{formatPaise(invoice.discountPaise)}</dd>
              <dt>{t("bill.tax")}</dt><dd className="text-right">{formatPaise(invoice.taxPaise)}</dd>
              <dt className="font-semibold">{t("bill.total")}</dt><dd className="text-right font-semibold">{formatPaise(invoice.totalPaise)}</dd>
              <dt>{t("bill.credited")}</dt><dd className="text-right">-{formatPaise(invoice.creditedPaise)}</dd>
              <dt>{t("bill.paid")}</dt><dd className="text-right">{formatPaise(invoice.paidPaise)}</dd>
              <dt>{t("bill.refunded")}</dt><dd className="text-right">-{formatPaise(invoice.refundedPaise)}</dd>
              <dt className="text-lg font-semibold">{t("bill.due")}</dt><dd className="text-right text-lg font-semibold">{formatPaise(invoice.duePaise)}</dd>
              <dt className="text-sm text-muted-foreground">{t("bill.advanceBalance")}</dt><dd className="text-right text-sm text-muted-foreground">{formatPaise(advance)}</dd>
            </dl>
          </Section>
          {split ? (
            <Section title={t("ins.dueSplit")}>
              <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm">
                <dt>{t("ins.insurerDue")}</dt><dd className="text-right font-semibold">{formatPaise(split.insurer)}</dd>
                <dt>{t("ins.patientDue")}</dt><dd className="text-right font-semibold">{formatPaise(split.patient)}</dd>
                <dt className="text-muted-foreground">{t("ins.paidByInsurer")}</dt><dd className="text-right text-muted-foreground">{formatPaise(split.paidByInsurer)}</dd>
              </dl>
              {split.claims.length ? <ul className="mt-2 text-sm">{split.claims.map((c) => <li key={c.id}><Link className="text-accent underline" href={`/insurance/claims/${c.id}`}>{c.number}</Link> · {t(`ins.status.${c.status}`)} · {formatPaise(c.claimedPaise)}</li>)}</ul> : null}
              {can("claim.manage") && claimable > 0 ? (
                <div className="mt-3">
                  <NewClaimForm
                    invoiceId={invoice.id}
                    policies={policies.filter((p) => p.active).map((p) => ({ id: p.id, name: `${insurers.find((i) => i.id === p.insurerId)?.name ?? ""} · ${p.policyNumber} (${p.validFrom} – ${p.validTo})` }))}
                    preAuths={preAuths.filter((a) => a.status === "APPROVED" || a.status === "PARTIAL").map((a) => ({ id: a.id, name: `${a.number} · ${formatPaise(a.approvedPaise ?? 0)}` }))}
                    suggested={(claimable / 100).toFixed(2)}
                  />
                </div>
              ) : null}
            </Section>
          ) : null}
          {invoice.status === "FINAL" && patientDue > 0 && can("payment.collect") ? (
            <Section title={t("bill.collect")}><PaymentForm patientId={patient.id} invoiceId={invoice.id} due={patientDue} advance={advance} counters={counters} /></Section>
          ) : null}
          {payments.length ? (
            <Section title={t("bill.payments")}>
              <ul className="space-y-1 text-sm">
                {payments.map((p) => (
                  <li key={p.id} className="flex flex-wrap justify-between gap-2">
                    <span>{p.receiptNumber} · {t(`bill.modes.${p.mode}`)}{p.reference ? ` (${p.reference})` : ""} · {formatIstDateTime(p.createdAt, locale)}</span>
                    <span className="tabular-nums">{formatPaise(p.amountPaise)} <a className="text-accent underline" href={`/api/pdf/receipt/${p.id}`} target="_blank" rel="noreferrer">{t("bill.receipt")}</a></span>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}
          {invoice.status === "FINAL" && can("invoice.refund") && invoice.paidPaise - invoice.refundedPaise > 0 ? (
            <Section title={t("bill.refund")}><RefundForm patientId={patient.id} invoiceId={invoice.id} counters={counters} /></Section>
          ) : null}
          {invoice.status === "FINAL" && can("invoice.credit") ? (
            <Section title={t("bill.creditNote")}>
              <ul className="mb-2 text-sm">{credits.map((c) => <li key={c.id}>{c.number} · {formatPaise(c.amountPaise)} · {c.reason}</li>)}</ul>
              <CreditNoteForm invoiceId={invoice.id} />
            </Section>
          ) : null}
          {refunds.length ? (
            <Section title={t("bill.refunded")}><ul className="text-sm">{refunds.map((r) => <li key={r.id}>{r.number} · {t(`bill.modes.${r.mode}`)} · {formatPaise(r.amountPaise)} · {r.reason}</li>)}</ul></Section>
          ) : null}
        </div>
      </div>
    </>
  );
}
