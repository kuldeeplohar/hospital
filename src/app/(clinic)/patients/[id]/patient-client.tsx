"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { PatientForm } from "@/modules/patients/components/patient-form";
import type { Allergy, Patient } from "@/modules/patients/domain/types";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Field, Input, Select, Textarea } from "@/shared/ui/form-controls";
import { addAllergyAction, documentLinkAction, mergePatientAction, removeAllergyAction, updatePatientAction, uploadPatientFileAction } from "../actions";

export function EditPatient({ patient }: { patient: Patient }) {
  const { t } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  if (!open) return <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>{t("patient.edit")}</Button>;
  return (
    <div role="dialog" aria-modal="true" aria-label={t("patient.edit")} className="fixed inset-0 z-50 overflow-y-auto bg-black/40 p-4">
      <div className="mx-auto max-w-4xl rounded-md bg-surface p-4">
        <div className="mb-3 flex items-center justify-between"><h2 className="text-lg font-semibold">{t("patient.edit")}</h2><Button variant="ghost" onClick={() => setOpen(false)}>{t("common.close")}</Button></div>
        <PatientForm
          mode="edit"
          initial={{
            name: patient.name, gender: patient.gender, dob: patient.dobEstimated ? "" : (patient.dob ?? ""), ageYears: patient.dobEstimated && patient.dob ? String(new Date().getFullYear() - Number(patient.dob.slice(0, 4))) : "",
            phone: patient.phone ?? "", phoneMissingReason: patient.phoneMissingReason ?? "", email: patient.email ?? "", address: patient.address ?? "", city: patient.city ?? "",
            pincode: patient.pincode ?? "", bloodGroup: patient.bloodGroup ?? "", abhaNumber: patient.abhaNumber ?? "", guardianName: patient.guardianName ?? "",
            guardianRelation: patient.guardianRelation ?? "", notes: patient.notes ?? "",
          }}
          action={(v) => updatePatientAction({ ...(v as object), patientId: patient.id, version: patient.version } as never)}
          onSaved={() => { setOpen(false); router.refresh(); }}
        />
      </div>
    </div>
  );
}

export function AllergyEditor({ patientId, allergies, canEdit }: { patientId: string; allergies: Allergy[]; canEdit: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ allergen: "", reaction: "", severity: "UNKNOWN" as Allergy["severity"] });
  return (
    <div>
      {error ? <Alert tone="danger" className="mb-2">{error}</Alert> : null}
      <ul className="mb-3 space-y-1">
        {allergies.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-2">
            <span><strong>{a.allergen}</strong> {a.reaction ? `— ${a.reaction}` : ""} ({t(`patient.severities.${a.severity}`)})</span>
            {canEdit ? (
              <Button size="sm" variant="ghost" disabled={pending} onClick={() => {
                const reason = window.prompt(t("common.reason"));
                if (!reason) return;
                start(async () => { const r = await removeAllergyAction({ patientId, allergyId: a.id, reason }); if (!r.ok) setError(t(r.error.message)); router.refresh(); });
              }}>{t("common.delete")}</Button>
            ) : null}
          </li>
        ))}
      </ul>
      {canEdit ? (
        <form className="grid gap-2 sm:grid-cols-[2fr_2fr_1fr_auto]" onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            setError(null);
            const r = await addAllergyAction({ patientId, ...form });
            if (!r.ok) setError(t(r.error.fieldErrors?.allergen?.[0] ?? r.error.message));
            else { setForm({ allergen: "", reaction: "", severity: "UNKNOWN" }); router.refresh(); }
          });
        }}>
          <Input aria-label={t("patient.allergen")} placeholder={t("patient.allergen")} value={form.allergen} onChange={(e) => setForm({ ...form, allergen: e.target.value })} required />
          <Input aria-label={t("patient.reaction")} placeholder={t("patient.reaction")} value={form.reaction} onChange={(e) => setForm({ ...form, reaction: e.target.value })} />
          <Select aria-label={t("patient.severity")} value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value as Allergy["severity"] })}>
            {(["UNKNOWN", "MILD", "MODERATE", "SEVERE"] as const).map((s) => <option key={s} value={s}>{t(`patient.severities.${s}`)}</option>)}
          </Select>
          <Button type="submit" size="sm" disabled={pending}>{t("patient.addAllergy")}</Button>
        </form>
      ) : null}
    </div>
  );
}

export function UploadDocument({ patientId }: { patientId: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState("REPORT");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select aria-label={t("patient.kind")} value={kind} onChange={(e) => setKind(e.target.value)} className="w-auto">
        {["REPORT", "PRESCRIPTION", "ID", "OTHER", "PHOTO"].map((k) => <option key={k} value={k}>{k === "PHOTO" ? t("patient.photo") : t(`patient.kinds.${k}`)}</option>)}
      </Select>
      <input ref={ref} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="hidden" onChange={(e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const fd = new FormData();
        fd.set("file", file);
        fd.set("patientId", patientId);
        fd.set("kind", kind);
        start(async () => {
          setError(null);
          const r = await uploadPatientFileAction(fd);
          if (!r.ok) setError(t(r.error.fieldErrors?.file?.[0] ?? r.error.message, r.error.params));
          router.refresh();
          if (ref.current) ref.current.value = "";
        });
      }} />
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => ref.current?.click()}>{pending ? t("common.saving") : t("patient.upload")}</Button>
      {error ? <span role="alert" className="text-sm text-danger">{error}</span> : null}
    </div>
  );
}

export function DocumentLink({ documentId }: { documentId: string }) {
  const { t } = useI18n();
  const [pending, start] = useTransition();
  return (
    <Button size="sm" variant="secondary" disabled={pending} onClick={() => start(async () => {
      const r = await documentLinkAction({ documentId });
      if (r.ok) window.open(r.data.url, "_blank", "noopener,noreferrer");
    })}>{t("common.view")}</Button>
  );
}

export function MergePatient({ sourceId }: { sourceId: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [targetUhid, setTarget] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form className="grid max-w-xl gap-3" onSubmit={(e) => {
      e.preventDefault();
      if (!window.confirm(t("patient.mergeHelp"))) return;
      start(async () => {
        setError(null);
        const r = await mergePatientAction({ sourceId, targetUhid, reason });
        if (!r.ok) setError(t(r.error.fieldErrors?.targetUhid?.[0] ?? r.error.fieldErrors?.reason?.[0] ?? r.error.message));
        else router.push(`/patients/${r.data.targetId}`);
      });
    }}>
      <p className="text-sm text-muted-foreground">{t("patient.mergeHelp")}</p>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Field id="merge-target" label={t("patient.mergeTarget")} required><Input id="merge-target" value={targetUhid} onChange={(e) => setTarget(e.target.value)} /></Field>
      <Field id="merge-reason" label={t("common.reason")} required><Textarea id="merge-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></Field>
      <Button type="submit" variant="danger" disabled={pending}>{t("patient.merge")}</Button>
    </form>
  );
}
