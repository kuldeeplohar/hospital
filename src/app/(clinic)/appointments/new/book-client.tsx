"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { PatientPicker } from "@/modules/patients/components/patient-picker";
import type { AcknowledgedWarning, Warning } from "@/shared/errors";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Field, Input, Select, Textarea } from "@/shared/ui/form-controls";
import { newIdempotencyKey } from "@/shared/ui/use-action-form";
import { searchPatientsAction } from "../../patients/actions";
import { bookAppointmentAction } from "../actions";
import { SlotPicker } from "../slot-picker";

export function BookClient({ doctors, preset }: { doctors: { id: string; name: string; specialization: string | null }[]; preset: { id: string; name: string; uhid: string } | null }) {
  const { t } = useI18n();
  const router = useRouter();
  const [patient, setPatient] = useState(preset);
  const [doctorId, setDoctorId] = useState(doctors[0]?.id ?? "");
  const [startAt, setStartAt] = useState<string | null>(null);
  const [source, setSource] = useState("RECEPTION");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<Warning[] | null>(null);
  const [ackReason, setAckReason] = useState("");
  const [pending, start] = useTransition();
  const key = useRef(newIdempotencyKey());
  const submit = (acks: AcknowledgedWarning[] = []) =>
    start(async () => {
      if (!patient || !startAt) return;
      setError(null);
      const r = await bookAppointmentAction({ patientId: patient.id, doctorId, startAt, source: source as never, reason, acknowledgedWarnings: acks, idempotencyKey: key.current } as never);
      if (r.ok) { router.push("/appointments"); return; }
      if (r.error.code === "WARNINGS_REQUIRE_REASON" && r.error.warnings) { setWarnings(r.error.warnings); return; }
      if (r.error.code === "SLOT_TAKEN") setStartAt(null);
      setError(t(r.error.fieldErrors?.startAt?.[0] ?? r.error.message, r.error.params));
    });
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-3">
        <Field id="pp" label={t("appt.choosePatient")} required>
          {patient ? (
            <div className="flex items-center justify-between rounded-md border border-border px-3 py-2"><span><strong>{patient.name}</strong> <span className="font-mono text-sm">{patient.uhid}</span></span><Button size="sm" variant="ghost" onClick={() => setPatient(null)}>{t("common.edit")}</Button></div>
          ) : <PatientPicker autoFocus search={(i) => searchPatientsAction(i as never)} onPick={(p) => setPatient({ id: p.id, name: p.name, uhid: p.uhid })} />}
        </Field>
        <Field id="doc" label={t("appt.doctor")} required>
          <Select id="doc" value={doctorId} onChange={(e) => { setDoctorId(e.target.value); setStartAt(null); }}>{doctors.map((d) => <option key={d.id} value={d.id}>{d.name}{d.specialization ? ` — ${d.specialization}` : ""}</option>)}</Select>
        </Field>
        <Field id="src" label={t("appt.source")}>
          <Select id="src" value={source} onChange={(e) => setSource(e.target.value)}>{["RECEPTION", "PHONE", "WALK_IN"].map((s) => <option key={s} value={s}>{t(`appt.sources.${s}`)}</option>)}</Select>
        </Field>
        <Field id="rsn" label={t("appt.reasonForVisit")}><Input id="rsn" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} /></Field>
      </div>
      <div className="space-y-3">
        {doctorId ? <SlotPicker doctorId={doctorId} selected={startAt ?? undefined} onPick={setStartAt} /> : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {warnings ? (
          <div className="space-y-2 rounded-md border border-warning/40 p-3">
            {warnings.map((w) => <Alert key={w.code} tone="warning">{t(w.message, w.params)}</Alert>)}
            <Field id="ack" label={t("common.reason")} required><Textarea id="ack" value={ackReason} onChange={(e) => setAckReason(e.target.value)} /></Field>
            <Button disabled={ackReason.trim().length < 3 || pending} onClick={() => submit(warnings.map((w) => ({ code: w.code, reason: ackReason })))}>{t("common.confirm")}</Button>
          </div>
        ) : null}
        <Button size="lg" disabled={!patient || !startAt || pending} onClick={() => submit()}>{pending ? t("common.saving") : t("appt.new")}</Button>
      </div>
    </div>
  );
}
