import Link from "next/link";
import { notFound } from "next/navigation";
import { AllergyBanner } from "@/modules/patients/components/allergy-banner";
import { guardPage } from "@/shared/auth/page";
import { formatIstDateTime, formatIstTime } from "@/shared/dates";
import { NotFoundError } from "@/shared/errors";
import { getT } from "@/shared/i18n/server";
import { formatPaise } from "@/shared/money";
import { Badge, PageHeader, Section } from "@/shared/ui/display";
import { VitalsForm } from "../../opd/vitals-form";
import { MonitoringForm } from "../../emergency/emergency-client";
import { PreAuthDecision, PreAuthForm } from "../../insurance/insurance-client";
import { DietForm } from "../../store/store-client";
import { MonitoringTable } from "../../emergency/monitoring-table";
import { DischargeButton, MarButton, MedOrderForm, NoteForm, StopMed, SummaryForm, TransferForm } from "../ipd-client";

export default async function AdmissionPage({ params }: { params: Promise<{ id: string }> }) {
  const g = await guardPage({ permission: ["ipd.view", "nursing.view"] });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { t, locale } = await getT();
  let adm;
  try {
    adm = await ctx.services.ipd.get(id);
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
  if (ctx.actor.branchScoped && adm.branchId !== ctx.actor.branchId) notFound();
  const [patient, allergies, wards, orders, mar, notes, summary, vitals] = await Promise.all([
    ctx.services.patients.get(adm.patientId), ctx.services.patients.activeAllergies(adm.patientId), ctx.services.ipd.wards(), ctx.services.ipd.medOrders(id),
    ctx.services.ipd.marForDay(id), ctx.services.ipd.notes(id), ctx.services.ipd.summary(id), ctx.services.opd.vitalsForPatient([adm.patientId], 8),
  ]);
  const finalBill = adm.status === "DISCHARGED" ? (await ctx.services.billing.listInvoices({ patientId: adm.patientId, limit: 50 })).items.find((i) => i.encounterId === adm.encounterId) ?? null : null;
  const showChart = ctx.tenant.modules.has("emergency") && ctx.permissions.has("icu.chart");
  const monitoring = showChart ? await ctx.services.emergency.monitoring(adm.encounterId) : [];
  const insuranceOn = ctx.tenant.modules.has("insurance") && ctx.permissions.has("insurance.view");
  const [policies, insurers, preAuths] = insuranceOn
    ? await Promise.all([ctx.services.insurance.policies(adm.patientId), ctx.services.insurance.insurers(), ctx.services.insurance.preAuths(adm.encounterId)])
    : [[], [], []];
  const dietOn = ctx.tenant.modules.has("store");
  const diets = dietOn ? await ctx.services.store.dietHistory(id) : [];
  const beds = wards.flatMap((w) => w.beds.map((b) => ({ ...b, label: `${w.name} · ${b.code}` })));
  const admitted = adm.status === "ADMITTED";
  const can = (p: string) => ctx.permissions.has(p) && ctx.tenant.access.mode !== "READ_ONLY";
  return (
    <>
      <PageHeader title={<>{adm.number} <Badge tone={admitted ? "info" : "success"}>{t(`ipd.status.${adm.status}`)}</Badge></>} description={<><Link className="text-accent underline" href={`/patients/${patient.id}`}>{patient.name}</Link> · {patient.uhid} · {formatIstDateTime(adm.admittedAt, locale)}</>} />
      <div className="mb-4"><AllergyBanner allergies={allergies} title={t("patient.allergyBanner")} emptyText={t("patient.noAllergies")} /></div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Section title={t("ipd.bedHistory")}>
          <ul className="text-sm">{adm.stays.map((s) => <li key={s.id}>{beds.find((b) => b.id === s.bedId)?.label} · {formatIstDateTime(s.startAt, locale)} → {s.endAt ? formatIstDateTime(s.endAt, locale) : t("ipd.now")}</li>)}</ul>
          {admitted && can("ipd.transfer") ? <TransferForm admissionId={id} beds={beds.filter((b) => b.status === "AVAILABLE").map((b) => ({ id: b.id, label: b.label }))} /> : null}
        </Section>
        <Section title={t("ipd.mar")}>
          {mar.length === 0 ? <p className="text-sm text-muted-foreground">{t("common.none")}</p> : (
            <ul className="divide-y divide-border text-sm">
              {mar.map((m) => (
                <li key={`${m.order.id}-${m.scheduledAt.toISOString()}`} className="flex flex-wrap items-center justify-between gap-2 py-1">
                  <span><strong>{formatIstTime(m.scheduledAt, locale)}</strong> {m.order.medicineName} {m.order.dose} {m.order.route}</span>
                  {m.recorded ? <Badge tone={m.recorded.status === "GIVEN" ? "success" : "warning"}>{m.recorded.status} {formatIstTime(m.recorded.givenAt, locale)}</Badge> : admitted && can("nursing.mar") ? <MarButton orderId={m.order.id} scheduledAt={m.scheduledAt.toISOString()} /> : null}
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section title={t("ipd.orders")}>
          <ul className="mb-2 text-sm">{orders.map((o) => <li key={o.id} className="flex flex-wrap items-center gap-2">{o.medicineName} · {o.dose} · {o.route} · {o.times.join(", ")} <Badge tone={o.status === "ACTIVE" ? "info" : "neutral"}>{t(`ipd.orderStatus.${o.status}`)}</Badge> {admitted && o.status === "ACTIVE" && can("prescription.write") ? <StopMed orderId={o.id} admissionId={id} /> : null}</li>)}</ul>
          {admitted && can("prescription.write") ? <MedOrderForm admissionId={id} /> : null}
        </Section>
        <Section title={t("patient.vitals")}>
          <ul className="mb-2 text-sm">{vitals.map((v) => <li key={v.id}>{formatIstDateTime(v.recordedAt, locale)}: {[v.systolic && v.diastolic ? `BP ${v.systolic}/${v.diastolic}` : null, v.pulse ? `P ${v.pulse}` : null, v.spo2 ? `SpO2 ${v.spo2}` : null, v.temperatureC ? `${v.temperatureC}°C` : null].filter(Boolean).join(" · ")}</li>)}</ul>
          {admitted && can("vitals.record") ? <VitalsForm patientId={adm.patientId} encounterId={adm.encounterId} /> : null}
        </Section>
        <Section title={t("ipd.notes")}>
          {admitted && can("nursing.chart") ? <NoteForm admissionId={id} /> : null}
          <ul className="mt-2 space-y-1 text-sm">{notes.map((n, i) => <li key={i}><Badge>{t(n.kind === "HANDOVER" ? "ipd.handover" : "ipd.note")}</Badge> <span className="text-muted-foreground">{formatIstDateTime(n.createdAt, locale)}</span> <span className="whitespace-pre-wrap">{n.note}</span></li>)}</ul>
        </Section>
        {insuranceOn ? (
          <Section title={t("ins.preAuth")}>
            <ul className="mb-2 space-y-2 text-sm">
              {preAuths.map((a) => (
                <li key={a.id}>
                  <strong>{a.number}</strong> · {formatPaise(a.requestedPaise)} · {t(`ins.paStatus.${a.status}`)}{a.approvedPaise !== null ? ` · ${t("ins.approved")} ${formatPaise(a.approvedPaise)}` : ""}
                  {can("claim.manage") && !["REJECTED", "CANCELLED"].includes(a.status) ? <PreAuthDecision preAuthId={a.id} version={a.version} /> : null}
                </li>
              ))}
            </ul>
            {admitted && can("claim.manage") ? <PreAuthForm encounterId={adm.encounterId} policies={policies.filter((p) => p.active).map((p) => ({ id: p.id, name: `${insurers.find((i) => i.id === p.insurerId)?.name ?? ""} · ${p.policyNumber}` }))} /> : null}
          </Section>
        ) : null}
        {dietOn ? (
          <Section title={t("store.diet")}>
            <ul className="mb-2 text-sm">{diets.map((d) => <li key={d.id}>{t(`store.diets.${d.dietType}`)}{d.notes ? ` · ${d.notes}` : ""} · {formatIstDateTime(d.startAt, locale)}{d.endAt ? ` → ${formatIstDateTime(d.endAt, locale)}` : ` → ${t("ipd.now")}`}</li>)}</ul>
            {admitted && can("diet.manage") ? <DietForm admissionId={id} /> : null}
          </Section>
        ) : null}
        {showChart ? (
          <Section title={t("er.monitoring")} className="xl:col-span-2">
            {admitted && can("icu.chart") ? <div className="mb-4"><MonitoringForm encounterId={adm.encounterId} /></div> : null}
            <MonitoringTable rows={monitoring} t={t} locale={locale} emptyText={t("common.none")} />
          </Section>
        ) : null}
        <Section title={t("ipd.summary")}>
          <SummaryForm admissionId={id} summary={summary ? { ...summary, signedAt: summary.signedAt?.toISOString() ?? null } : null} canEdit={can("ipd.discharge")} canSign={can("prescription.sign")} />
        </Section>
      </div>
      {finalBill ? <p className="mt-4"><Link className="text-accent underline" href={`/billing/${finalBill.id}`}>{t("bill.invoice")} {finalBill.number} →</Link></p> : null}
      {admitted && can("ipd.discharge") ? <div className="mt-4"><DischargeButton admissionId={id} /></div> : null}
    </>
  );
}
