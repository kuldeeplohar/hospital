import { notFound } from "next/navigation";
import Link from "next/link";
import { guardPage } from "@/shared/auth/page";
import { formatIstDateTime } from "@/shared/dates";
import { getT } from "@/shared/i18n/server";
import { AllergyBanner } from "@/modules/patients/components/allergy-banner";
import { Alert, Badge, PageHeader, Section } from "@/shared/ui/display";
import { CloseCaseForm, MlcAddendumForm, MlcForm, MonitoringForm, StartTreatmentButton, TriageButtons } from "../emergency-client";
import { MonitoringTable } from "../monitoring-table";
import { triageTone } from "../triage";

export default async function EmergencyCasePage({ params }: { params: Promise<{ id: string }> }) {
  const g = await guardPage({ permission: "emergency.view" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { id } = await params;
  const { t, locale } = await getT();
  const c = await ctx.services.emergency.get(id);
  if (ctx.actor.branchScoped && c.branchId !== ctx.actor.branchId) notFound();
  const [patient, allergies, mlc, monitoring] = await Promise.all([
    ctx.services.patients.get(c.patientId), ctx.services.patients.activeAllergies(c.patientId), ctx.services.emergency.mlc(id), ctx.services.emergency.monitoring(c.encounterId),
  ]);
  const writable = ctx.tenant.access.mode !== "READ_ONLY";
  const can = (p: string) => ctx.permissions.has(p) && writable;
  const open = c.status !== "CLOSED";
  const beds = open && ctx.tenant.modules.has("ipd") && can("ipd.admit")
    ? (await ctx.services.ipd.wards(ctx.actor.branchId)).flatMap((w) => w.beds.filter((b) => b.status === "AVAILABLE").map((b) => ({ id: b.id, label: `${w.name} · ${b.code}` })))
    : [];
  const target = patient.mergedIntoId ? await ctx.services.repos.patients.findById(patient.mergedIntoId) : null;
  return (
    <>
      <PageHeader
        title={<>{c.number} <Badge tone={triageTone(c.triageLevel)}>{c.triageLevel ? t(`er.levels.${c.triageLevel}`) : t("er.notTriaged")}</Badge> <Badge>{t(`er.status.${c.status}`)}</Badge></>}
        description={<><Link className="text-accent underline" href={`/patients/${patient.id}`}>{patient.name}</Link> · {patient.uhid} · {formatIstDateTime(c.arrivedAt, locale)}{c.complaint ? ` · ${c.complaint}` : ""}</>}
      />
      {patient.isUnknown && !patient.mergedIntoId ? (
        <Alert tone="warning" className="mb-4">{t("er.identifyHint")} <Link className="underline" href={`/patients/${patient.id}`}>{t("er.identify")} →</Link></Alert>
      ) : null}
      {target ? <Alert tone="info" className="mb-4">{t("patient.mergedInto", { uhid: target.uhid })} <Link className="underline" href={`/patients/${target.id}`}>{target.name}</Link></Alert> : null}
      <div className="mb-4"><AllergyBanner allergies={allergies} title={t("patient.allergyBanner")} emptyText={t("patient.noAllergies")} /></div>
      <div className="grid gap-4 xl:grid-cols-2">
        {open && can("emergency.triage") ? (
          <Section title={t("er.triage")}>
            <TriageButtons caseId={c.id} version={c.version} current={c.triageLevel} />
            {c.status === "WAITING" ? <div className="mt-3"><StartTreatmentButton caseId={c.id} version={c.version} /></div> : null}
          </Section>
        ) : null}
        <Section title={t("er.mlc")}>
          {mlc ? (
            <div className="space-y-1 text-sm">
              <p><strong>{mlc.mlcNumber}</strong> · {formatIstDateTime(mlc.filedAt, locale)}</p>
              {mlc.policeStation ? <p>{t("er.policeStation")}: {mlc.policeStation}</p> : null}
              {mlc.informedTo ? <p>{t("er.informedTo")}: {mlc.informedTo}{mlc.informedAt ? ` · ${formatIstDateTime(mlc.informedAt, locale)}` : ""}</p> : null}
              <p className="whitespace-pre-wrap"><strong>{t("er.incident")}:</strong> {mlc.incident}</p>
              <p className="whitespace-pre-wrap"><strong>{t("er.injuries")}:</strong> {mlc.injuries}</p>
              {mlc.addenda.map((a) => <p key={a.id} className="border-l-2 border-border pl-2">{formatIstDateTime(a.createdAt, locale)}: {a.note}</p>)}
              {can("emergency.mlc") ? <MlcAddendumForm caseId={c.id} /> : null}
            </div>
          ) : can("emergency.mlc") ? <MlcForm caseId={c.id} broughtBy={c.broughtBy} /> : <p className="text-sm text-muted-foreground">{t("common.none")}</p>}
        </Section>
      </div>
      <Section title={t("er.monitoring")} className="mt-4">
        {open && can("icu.chart") ? <div className="mb-4"><MonitoringForm encounterId={c.encounterId} /></div> : null}
        <MonitoringTable rows={monitoring} t={t} locale={locale} emptyText={t("common.none")} />
      </Section>
      {open && can("emergency.triage") ? (
        <Section title={t("er.close")} className="mt-4"><CloseCaseForm caseId={c.id} version={c.version} beds={beds} /></Section>
      ) : (
        <Section title={t("er.outcome")} className="mt-4">
          <p className="text-sm">{c.outcome ? t(`er.outcomes.${c.outcome}`) : ""} {c.closedAt ? `· ${formatIstDateTime(c.closedAt, locale)}` : ""} {c.outcomeNote ?? ""}</p>
          {c.admissionId ? <Link className="text-accent underline" href={`/ipd/${c.admissionId}`}>{t("ipd.admitted")} →</Link> : null}
        </Section>
      )}
    </>
  );
}
