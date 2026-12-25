import Link from "next/link";
import { CHECKLIST_PHASES, parseChecklist, readyToStart } from "@/modules/ot/domain/types";
import { AllergyBanner } from "@/modules/patients/components/allergy-banner";
import { guardPage } from "@/shared/auth/page";
import { formatIstDateTime } from "@/shared/dates";
import { getT } from "@/shared/i18n/server";
import { formatPaise } from "@/shared/money";
import { Alert, Badge, PageHeader, Section } from "@/shared/ui/display";
import { CancelSurgeryForm, ChecklistForm, CompleteSurgeryButton, ConsentForm, ConsumableForm, OpNoteForm, StartSurgeryForm } from "../ot-client";

export default async function SurgeryPage({ params }: { params: Promise<{ id: string }> }) {
  const g = await guardPage({ permission: "ot.view" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { id } = await params;
  const { t, locale } = await getT();
  const s = await ctx.services.ot.get(id);
  const [patient, allergies, rooms, doctors, consent] = await Promise.all([
    ctx.services.patients.get(s.patientId), ctx.services.patients.activeAllergies(s.patientId), ctx.services.ot.rooms(), ctx.services.schedule.listDoctors(), ctx.services.settings.get("ot.consent"),
  ]);
  const writable = ctx.tenant.access.mode !== "READ_ONLY";
  const can = (p: string) => ctx.permissions.has(p) && writable;
  const checklist = parseChecklist(s.checklist);
  const open = s.status === "SCHEDULED" || s.status === "IN_PROGRESS";
  const docName = (did: string | null) => doctors.find((d) => d.id === did)?.name ?? "—";
  return (
    <>
      <PageHeader
        title={<>{s.number} <Badge>{t(`ot.status.${s.status}`)}</Badge> {s.emergency ? <Badge tone="danger">{t("ot.emergency")}</Badge> : null}</>}
        description={<><Link className="text-accent underline" href={`/patients/${patient.id}`}>{patient.name}</Link> · {patient.uhid} · {s.procedure}</>}
      />
      <div className="mb-4"><AllergyBanner allergies={allergies} title={t("patient.allergyBanner")} emptyText={t("patient.noAllergies")} /></div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Section title={t("ot.details")}>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-muted-foreground">{t("ot.room")}</dt><dd>{rooms.find((r) => r.id === s.roomId)?.name}</dd>
            <dt className="text-muted-foreground">{t("common.time")}</dt><dd>{formatIstDateTime(s.scheduledStart, locale)} – {formatIstDateTime(s.scheduledEnd, locale)}</dd>
            <dt className="text-muted-foreground">{t("ot.surgeon")}</dt><dd>{docName(s.surgeonId)}</dd>
            <dt className="text-muted-foreground">{t("ot.anaesthetist")}</dt><dd>{docName(s.anaesthetistId)}{s.anaesthesiaType ? ` · ${s.anaesthesiaType}` : ""}</dd>
            <dt className="text-muted-foreground">{t("ot.charge")}</dt><dd>{formatPaise(s.chargePaise)}</dd>
            {s.startedAt ? <><dt className="text-muted-foreground">{t("ot.started")}</dt><dd>{formatIstDateTime(s.startedAt, locale)}</dd></> : null}
            {s.endedAt ? <><dt className="text-muted-foreground">{t("ot.ended")}</dt><dd>{formatIstDateTime(s.endedAt, locale)}</dd></> : null}
          </dl>
          {s.overrideReason ? <Alert tone="danger" className="mt-2">{t("ot.overridden")}: {s.overrideReason}</Alert> : null}
          {s.cancelReason ? <Alert tone="info" className="mt-2">{t("ot.cancelled")}: {s.cancelReason}</Alert> : null}
        </Section>
        <Section title={t("ot.consent")}>
          {s.consentAt ? (
            <p className="text-sm">{s.consentBy} ({s.consentRelation}){s.consentWitness ? ` · ${t("ot.witness")}: ${s.consentWitness}` : ""} · {formatIstDateTime(s.consentAt, locale)} · {t("ot.consentVersion")} {s.consentTextVersion}</p>
          ) : open && can("ot.notes") ? <ConsentForm surgeryId={s.id} version={s.version} text={locale === "hi" ? consent.hi : consent.en} textVersion={consent.version} /> : <Alert tone="warning">{t("ot.noConsent")}</Alert>}
        </Section>
      </div>
      <Section title={t("ot.checklist")} className="mt-4">
        <div className="grid gap-4 md:grid-cols-3">
          {CHECKLIST_PHASES.map((phase) => (
            <div key={phase}>
              <ChecklistForm surgeryId={s.id} version={s.version} phase={phase} items={checklist[phase]?.items ?? {}} disabled={!open || !can("ot.notes")} />
              {checklist[phase] ? <p className="mt-1 text-xs text-muted-foreground">{formatIstDateTime(new Date(checklist[phase].at), locale)}</p> : null}
            </div>
          ))}
        </div>
      </Section>
      {s.status === "SCHEDULED" && can("ot.notes") ? (
        <Section title={t("ot.start")} className="mt-4"><StartSurgeryForm surgeryId={s.id} version={s.version} needsOverride={!readyToStart(checklist)} emergency={s.emergency} /></Section>
      ) : null}
      {s.status !== "SCHEDULED" && s.status !== "CANCELLED" ? (
        <>
          <Section title={t("ot.consumables")} className="mt-4">
            <ul className="mb-2 text-sm">{s.consumables.map((c) => <li key={c.id}>{c.itemName} × {c.quantity} · {formatPaise(c.unitPricePaise * c.quantity)}</li>)}</ul>
            {can("ot.notes") ? <ConsumableForm surgeryId={s.id} /> : null}
          </Section>
          <Section title={t("ot.opNote")} className="mt-4">
            {can("ot.notes") || s.noteSignedAt ? <OpNoteForm surgeryId={s.id} version={s.version} note={s.operativeNote ?? ""} signed={!!s.noteSignedAt} canSign={can("prescription.sign")} /> : null}
          </Section>
        </>
      ) : null}
      {s.status === "IN_PROGRESS" && can("ot.notes") ? <Section title={t("ot.complete")} className="mt-4"><CompleteSurgeryButton surgeryId={s.id} version={s.version} /></Section> : null}
      {s.status === "SCHEDULED" && can("ot.schedule") ? <Section title={t("ot.cancel")} className="mt-4"><CancelSurgeryForm surgeryId={s.id} version={s.version} /></Section> : null}
    </>
  );
}
