import Link from "next/link";
import { notFound } from "next/navigation";
import { AllergyBanner } from "@/modules/patients/components/allergy-banner";
import { guardPage } from "@/shared/auth/page";
import { ageOn, formatIstDateTime } from "@/shared/dates";
import { getT } from "@/shared/i18n/server";
import { Badge, PageHeader, Section } from "@/shared/ui/display";
import { Button } from "@/shared/ui/button";
import { CertificateForm, FinishButton, RxEditor, SignedActions } from "./rx-editor";

export default async function ConsultPage({ params }: { params: Promise<{ encounterId: string }> }) {
  const g = await guardPage({ permission: "prescription.write" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { encounterId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(encounterId)) notFound();
  const { t, locale } = await getT();
  const encounter = await ctx.services.opd.encounter(encounterId);
  if (!encounter) notFound();
  const writable = ctx.tenant.access.mode !== "READ_ONLY";
  const rx = writable ? await ctx.services.prescriptions.openForEncounter(ctx.actor, encounterId) : null;
  const patient = await ctx.services.patients.get(encounter.patientId);
  const ids = await ctx.services.patients.historyIds(patient.id);
  const [allergies, history, vitals, templates, doctors] = await Promise.all([
    ctx.services.patients.activeAllergies(patient.id),
    ctx.services.prescriptions.listForPatient(ids, 10),
    ctx.services.opd.vitalsForPatient(ids, 5),
    ctx.services.prescriptions.templates(ctx.actor),
    ctx.services.schedule.listDoctors(),
  ]);
  const doctorName = (id: string) => doctors.find((d) => d.id === id)?.name ?? "";
  const previous = history.filter((h) => h.id !== rx?.id && h.status === "SIGNED");
  return (
    <>
      <PageHeader
        title={patient.name}
        description={`${patient.uhid} · ${patient.dob ? `${ageOn(patient.dob)} y` : ""} · ${t(`patient.genders.${patient.gender}`)}`}
        actions={<><Button asChild variant="secondary"><Link href="/consult">{t("rx.queue")}</Link></Button><Button asChild variant="secondary"><Link href={`/patients/${patient.id}`}>{t("patient.details")}</Link></Button>{writable ? <FinishButton encounterId={encounterId} /> : null}</>}
      />
      <div className="mb-3"><AllergyBanner allergies={allergies} title={t("patient.allergyBanner")} emptyText={t("patient.noAllergies")} /></div>
      <div className="grid gap-4 xl:grid-cols-[22rem_1fr]">
        <div className="space-y-4">
          <Section title={t("patient.vitals")}>
            {vitals.length === 0 ? <p className="text-sm text-muted-foreground">{t("common.none")}</p> : (
              <ul className="space-y-1 text-sm">{vitals.map((v) => (
                <li key={v.id}><span className="text-muted-foreground">{formatIstDateTime(v.recordedAt, locale)}</span><br />
                  {[v.systolic && v.diastolic ? `BP ${v.systolic}/${v.diastolic}` : null, v.pulse ? `P ${v.pulse}` : null, v.spo2 ? `SpO2 ${v.spo2}%` : null, v.temperatureC ? `${v.temperatureC}°C` : null, v.weightKg ? `${v.weightKg} kg` : null].filter(Boolean).join(" · ")}</li>
              ))}</ul>
            )}
          </Section>
          <Section title={t("rx.previous")}>
            {previous.length === 0 ? <p className="text-sm text-muted-foreground">{t("common.none")}</p> : (
              <ul className="space-y-3 text-sm">
                {previous.map((h) => (
                  <li key={h.id} className="border-b border-border pb-2">
                    <p className="text-muted-foreground">{h.signedAt ? formatIstDateTime(h.signedAt, locale) : ""} · {doctorName(h.doctorId)} {h.supersededAt ? <Badge>{t("rx.superseded")}</Badge> : null}</p>
                    {h.diagnosis ? <p><strong>{h.diagnosis}</strong></p> : null}
                    <ul>{h.items.map((i, n) => <li key={n}>{i.medicineName} — {i.dose}, {i.frequency}, {i.durationDays}d</li>)}</ul>
                    <a className="text-accent underline" href={`/api/pdf/prescription/${h.id}`} target="_blank" rel="noreferrer">{t("rx.pdf")}</a>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
        <div className="space-y-4">
          {rx ? (
            rx.status === "DRAFT" ? (
              <Section title={<>{t("rx.title")} <Badge tone="info">{t("rx.draft")}</Badge> {rx.versionNo > 1 ? <Badge>{t("rx.version", { n: rx.versionNo })}</Badge> : null}</>}>
                <RxEditor rx={rx} templates={templates} canSign={ctx.permissions.has("prescription.sign") && !!ctx.actor.roleKeys?.includes("doctor")} />
              </Section>
            ) : (
              <Section title={<>{t("rx.title")} <Badge tone="success">{t("rx.signed")}</Badge> {rx.versionNo > 1 ? <Badge>{t("rx.version", { n: rx.versionNo })}</Badge> : null}</>}>
                <div className="space-y-2 text-sm">
                  {rx.diagnosis ? <p><strong>{t("rx.diagnosis")}:</strong> {rx.diagnosis}</p> : null}
                  <ul className="list-disc pl-5">{rx.items.map((i, n) => <li key={n}>{i.medicineName} — {i.dose}, {i.frequency}, {i.durationDays}d {i.instructions ? `(${i.instructions})` : ""}</li>)}</ul>
                  {rx.advice ? <p className="whitespace-pre-wrap"><strong>{t("rx.advice")}:</strong> {rx.advice}</p> : null}
                </div>
                <SignedActions rxId={rx.id} canAmend={ctx.permissions.has("prescription.amend")} />
              </Section>
            )
          ) : null}
          {ctx.permissions.has("certificate.issue") && writable ? (
            <Section title={t("rx.certificate")}><CertificateForm patientId={patient.id} encounterId={encounterId} /></Section>
          ) : null}
        </div>
      </div>
    </>
  );
}
