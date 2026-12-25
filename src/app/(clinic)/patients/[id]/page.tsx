import Link from "next/link";
import { notFound } from "next/navigation";
import { AllergyBanner } from "@/modules/patients/components/allergy-banner";
import { guardPage } from "@/shared/auth/page";
import { ageOn, formatIstDateTime } from "@/shared/dates";
import { NotFoundError } from "@/shared/errors";
import { getT } from "@/shared/i18n/server";
import { Button } from "@/shared/ui/button";
import { Alert, Badge, PageHeader, Section, Table, Td, Th } from "@/shared/ui/display";
import { ConsentPanel } from "@/modules/whatsapp/components/consent-panel";
import { recordConsentAction } from "../../settings/actions";
import { AllergyEditor, DocumentLink, EditPatient, MergePatient, UploadDocument } from "./patient-client";

export default async function PatientPage({ params }: { params: Promise<{ id: string }> }) {
  const g = await guardPage({ permission: "patient.view" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { t, locale } = await getT();
  let patient;
  try {
    patient = await ctx.services.patients.get(id);
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
  const ids = await ctx.services.patients.historyIds(id);
  const [family, appts, vitals, allergies, docs] = await Promise.all([
    ctx.services.patients.family(patient),
    ctx.services.appointments.listForPatient(ids, 20),
    ctx.services.opd.vitalsForPatient(ids, 10),
    ctx.services.repos.patients.activeAllergies(id),
    ctx.permissions.has("patient.documents") ? ctx.services.repos.patients.documents(ids) : Promise.resolve([]),
  ]);
  const consents = await ctx.services.messaging.consentsForPatient(id);
  const has = (m: "ipd" | "emergency" | "ot", perm: string) => ctx.tenant.modules.has(m) && ctx.permissions.has(perm);
  const [erCases, admissions, surgeries] = await Promise.all([
    has("emergency", "emergency.view") ? ctx.services.emergency.forPatient(id) : Promise.resolve([]),
    has("ipd", "ipd.view") ? ctx.services.repos.ipd.admissionsForPatient(ids) : Promise.resolve([]),
    has("ot", "ot.view") ? ctx.services.ot.forPatient(id) : Promise.resolve([]),
  ]);
  const hospitalHistory = [
    ...erCases.map((c) => ({ key: c.id, at: c.arrivedAt, href: `/emergency/${c.id}`, label: `${c.number} · ${t("menu.emergency")}`, status: t(`er.status.${c.status}`) })),
    ...admissions.map((a) => ({ key: a.id, at: a.admittedAt, href: `/ipd/${a.id}`, label: `${a.number} · ${t("menu.ipd")}`, status: t(`ipd.status.${a.status}`) })),
    ...surgeries.map((x) => ({ key: x.id, at: x.scheduledStart, href: `/ot/${x.id}`, label: `${x.number} · ${x.procedure}`, status: t(`ot.status.${x.status}`) })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());
  const latestConsent = (["ESSENTIAL_MESSAGES", "MARKETING", "DATA_PROCESSING"] as const).flatMap((k) => { const c = consents.find((x) => x.kind === k); return c ? [{ kind: k, granted: c.granted, textVersion: c.textVersion }] : []; });
  const canEdit = ctx.permissions.has("patient.update") && ctx.tenant.access.mode !== "READ_ONLY" && !patient.mergedIntoId;
  const mergedTarget = patient.mergedIntoId ? await ctx.services.repos.patients.findById(patient.mergedIntoId) : null;
  return (
    <>
      <PageHeader
        title={<>{patient.name} {patient.isUnknown ? <Badge tone="warning">{t("patient.unknown")}</Badge> : null}</>}
        description={`${patient.uhid} · ${patient.dob ? `${ageOn(patient.dob)} ${patient.dobEstimated ? `(${t("patient.estimated")})` : ""}` : "—"} · ${t(`patient.genders.${patient.gender}`)} · ${patient.phone ?? patient.phoneMissingReason ?? ""}`}
        actions={
          <>
            {ctx.permissions.has("appointment.create") && !patient.mergedIntoId ? <Button asChild variant="secondary"><Link href={`/appointments/new?patientId=${patient.id}`}>{t("appt.new")}</Link></Button> : null}
            {ctx.permissions.has("opd.token.create") && !patient.mergedIntoId ? <Button asChild><Link href={`/reception?patientId=${patient.id}`}>{t("opd.walkIn")}</Link></Button> : null}
          </>
        }
      />
      {mergedTarget ? <Alert tone="warning" className="mb-4">{t("patient.mergedInto", { uhid: mergedTarget.uhid })} <Link className="underline" href={`/patients/${mergedTarget.id}`}>{mergedTarget.name}</Link></Alert> : null}
      <div className="mb-4"><AllergyBanner allergies={allergies} title={t("patient.allergyBanner")} emptyText={t("patient.noAllergies")} /></div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={t("patient.details")} actions={canEdit ? <EditPatient patient={patient} /> : null}>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">{t("patient.guardianName")}</dt><dd>{patient.guardianName ?? "—"} {patient.guardianRelation ? `(${patient.guardianRelation})` : ""}</dd>
            <dt className="text-muted-foreground">{t("patient.address")}</dt><dd className="break-words">{[patient.address, patient.city, patient.pincode].filter(Boolean).join(", ") || "—"}</dd>
            <dt className="text-muted-foreground">{t("patient.bloodGroup")}</dt><dd>{patient.bloodGroup ?? "—"}</dd>
            <dt className="text-muted-foreground">{t("patient.abha")}</dt><dd>{patient.abhaNumber ?? "—"}</dd>
            <dt className="text-muted-foreground">{t("common.email")}</dt><dd className="break-all">{patient.email ?? "—"}</dd>
            <dt className="text-muted-foreground">{t("patient.notes")}</dt><dd className="whitespace-pre-wrap break-words">{patient.notes ?? "—"}</dd>
          </dl>
        </Section>
        <Section title={t("patient.allergies")}>
          <AllergyEditor patientId={patient.id} allergies={allergies} canEdit={canEdit} />
        </Section>
        <Section title={t("consent.title")}>
          <ConsentPanel patientId={patient.id} latest={latestConsent} canEdit={canEdit} record={recordConsentAction} />
        </Section>
        <Section title={t("patient.family")}>
          {family.length === 0 ? <p className="text-sm text-muted-foreground">{t("common.none")}</p> : (
            <ul className="space-y-1">{family.map((f) => <li key={f.id}><Link className="text-accent underline-offset-4 hover:underline" href={`/patients/${f.id}`}>{f.name}</Link> <span className="font-mono text-sm text-muted-foreground">{f.uhid}</span></li>)}</ul>
          )}
        </Section>
        <Section title={t("patient.vitals")}>
          {vitals.length === 0 ? <p className="text-sm text-muted-foreground">{t("common.none")}</p> : (
            <ul className="space-y-1 text-sm">
              {vitals.map((v) => (
                <li key={v.id}>
                  <span className="text-muted-foreground">{formatIstDateTime(v.recordedAt, locale)}:</span>{" "}
                  {[v.systolic && v.diastolic ? `BP ${v.systolic}/${v.diastolic}` : null, v.pulse ? `P ${v.pulse}` : null, v.spo2 ? `SpO2 ${v.spo2}%` : null, v.temperatureC ? `T ${v.temperatureC}°C` : null, v.weightKg ? `Wt ${v.weightKg} kg` : null, v.bloodSugar ? `Sugar ${v.bloodSugar}` : null].filter(Boolean).join(" · ")}
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
      <Section title={t("patient.visits")} className="mt-4">
        {appts.length === 0 ? <p className="text-sm text-muted-foreground">{t("common.none")}</p> : (
          <Table>
            <thead><tr><Th>{t("appt.date")}</Th><Th>{t("appt.doctor")}</Th><Th>{t("common.status")}</Th><Th>{t("appt.source")}</Th></tr></thead>
            <tbody>
              {appts.map((a) => (
                <tr key={a.id}><Td className="text-sm">{formatIstDateTime(a.startAt, locale)}</Td><Td>{a.doctorName}</Td><Td><Badge>{t(`appt.status.${a.status}`)}</Badge></Td><Td>{t(`appt.sources.${a.source}`)}</Td></tr>
              ))}
            </tbody>
          </Table>
        )}
        {!ctx.permissions.has("patient.clinical.view") ? <p className="mt-2 text-sm text-muted-foreground">{t("patient.clinicalHidden")}</p> : null}
      </Section>
      {ctx.permissions.has("patient.documents") ? (
        <Section title={t("patient.documents")} className="mt-4" actions={canEdit ? <UploadDocument patientId={patient.id} /> : null}>
          {docs.length === 0 ? <p className="text-sm text-muted-foreground">{t("common.none")}</p> : (
            <ul className="divide-y divide-border">
              {docs.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="break-all text-sm">{d.fileName} <span className="text-muted-foreground">({t(`patient.kinds.${d.kind}`)}, {Math.ceil(d.sizeBytes / 1024)} KB, {formatIstDateTime(d.createdAt, locale)})</span></span>
                  <DocumentLink documentId={d.id} />
                </li>
              ))}
            </ul>
          )}
        </Section>
      ) : null}
      {hospitalHistory.length ? (
        <Section title={t("patient.hospitalHistory")} className="mt-4">
          <ul className="text-sm">{hospitalHistory.map((h) => <li key={h.key}><Link className="text-accent underline" href={h.href}>{h.label}</Link> · {h.status} · {formatIstDateTime(h.at, locale)}</li>)}</ul>
        </Section>
      ) : null}
      {ctx.permissions.has("patient.merge") && !patient.mergedIntoId && ctx.tenant.access.mode !== "READ_ONLY" ? (
        <Section title={t("patient.merge")} className="mt-4"><MergePatient sourceId={patient.id} /></Section>
      ) : null}
    </>
  );
}
