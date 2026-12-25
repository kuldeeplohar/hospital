"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { ER_OUTCOMES, TRIAGE_LEVELS } from "@/modules/emergency/domain/types";
import { PatientPicker } from "@/modules/patients/components/patient-picker";
import type { Warning } from "@/shared/errors";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Field, Input, Select, Textarea } from "@/shared/ui/form-controls";
import { newIdempotencyKey } from "@/shared/ui/use-action-form";
import { useRun, type RunResult } from "@/shared/ui/use-run";
import { searchPatientsAction } from "../patients/actions";
import { closeCaseAction, erRegisterAction, mlcAction, mlcAddendumAction, monitoringAction, startTreatmentAction, triageAction } from "./actions";

const asRun = (p: Promise<unknown>) => p as Promise<RunResult>;

/** Quick registration: pick a known patient, or register an unknown one with no details. Nothing is required. */
export function ErRegisterForm() {
  const { run, pending, error, t } = useRun();
  const [patient, setPatient] = useState<{ id: string; name: string } | null>(null);
  const [v, setV] = useState({ gender: "NOT_STATED", approxAgeYears: "", description: "", complaint: "", broughtBy: "" });
  const [done, setDone] = useState<{ id: string; number: string } | null>(null);
  const key = useRef(newIdempotencyKey());
  const submit = () => run(() => asRun(erRegisterAction({ patientId: patient?.id, ...v, approxAgeYears: v.approxAgeYears || undefined, idempotencyKey: key.current } as never)), (d) => {
    key.current = newIdempotencyKey();
    setDone(d as { id: string; number: string });
    setPatient(null);
    setV({ gender: "NOT_STATED", approxAgeYears: "", description: "", complaint: "", broughtBy: "" });
  });
  return (
    <div className="space-y-3">
      {patient ? (
        <p className="flex items-center gap-2"><strong>{patient.name}</strong> <Button size="sm" variant="ghost" onClick={() => setPatient(null)}>{t("common.change")}</Button></p>
      ) : (
        <>
          <PatientPicker search={(i) => searchPatientsAction(i as never)} onPick={(p) => setPatient({ id: p.id, name: p.name })} />
          <p className="text-sm text-muted-foreground">{t("er.unknownHint")}</p>
          <div className="grid gap-2 sm:grid-cols-3">
            <Field id="er-gender" label={t("patient.gender")}>
              <Select id="er-gender" value={v.gender} onChange={(e) => setV({ ...v, gender: e.target.value })}>
                {["NOT_STATED", "MALE", "FEMALE", "OTHER"].map((g) => <option key={g} value={g}>{t(`patient.genders.${g}`)}</option>)}
              </Select>
            </Field>
            <Field id="er-age" label={t("er.approxAge")}><Input id="er-age" inputMode="numeric" value={v.approxAgeYears} onChange={(e) => setV({ ...v, approxAgeYears: e.target.value })} /></Field>
            <Field id="er-desc" label={t("er.description")}><Input id="er-desc" value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
          </div>
        </>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        <Field id="er-complaint" label={t("er.complaint")}><Input id="er-complaint" value={v.complaint} onChange={(e) => setV({ ...v, complaint: e.target.value })} /></Field>
        <Field id="er-brought" label={t("er.broughtBy")}><Input id="er-brought" value={v.broughtBy} onChange={(e) => setV({ ...v, broughtBy: e.target.value })} /></Field>
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {done ? <Alert tone="success"><Link className="underline" href={`/emergency/${done.id}`}>{done.number} →</Link></Alert> : null}
      <Button size="lg" variant="danger" disabled={pending} onClick={submit}>{t("er.register")}</Button>
    </div>
  );
}

export function TriageButtons({ caseId, version, current }: { caseId: string; version: number; current: string | null }) {
  const { run, pending, error, t } = useRun();
  const tone: Record<string, "danger" | "secondary" | "primary"> = { RED: "danger", ORANGE: "danger", YELLOW: "secondary", GREEN: "secondary", BLUE: "secondary" };
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-2" role="group" aria-label={t("er.triage")}>
        {TRIAGE_LEVELS.map((l) => (
          <Button key={l} size="sm" variant={current === l ? "primary" : (tone[l] ?? "secondary")} aria-pressed={current === l} disabled={pending} onClick={() => run(() => asRun(triageAction({ caseId, version, level: l })))}>
            {t(`er.levels.${l}`)}
          </Button>
        ))}
      </div>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
    </div>
  );
}

export function StartTreatmentButton({ caseId, version }: { caseId: string; version: number }) {
  const { run, pending, error, t } = useRun();
  return (
    <span>
      <Button disabled={pending} onClick={() => run(() => asRun(startTreatmentAction({ caseId, version })))}>{t("er.startTreatment")}</Button>
      {error ? <span role="alert" className="ml-2 text-sm text-danger">{error}</span> : null}
    </span>
  );
}

export function CloseCaseForm({ caseId, version, beds }: { caseId: string; version: number; beds: { id: string; label: string }[] }) {
  const { run, pending, error, t } = useRun();
  const [v, setV] = useState({ outcome: "DISCHARGED", bedId: beds[0]?.id ?? "", note: "" });
  const key = useRef(newIdempotencyKey());
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-3">
        <Field id="er-outcome" label={t("er.outcome")}>
          <Select id="er-outcome" value={v.outcome} onChange={(e) => setV({ ...v, outcome: e.target.value })}>
            {ER_OUTCOMES.map((o) => <option key={o} value={o}>{t(`er.outcomes.${o}`)}</option>)}
          </Select>
        </Field>
        {v.outcome === "ADMITTED" ? (
          <Field id="er-bed" label={t("ipd.bed")}>
            {beds.length ? <Select id="er-bed" value={v.bedId} onChange={(e) => setV({ ...v, bedId: e.target.value })}>{beds.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</Select> : <p className="text-sm text-muted-foreground">{t("ipd.noFreeBeds")}</p>}
          </Field>
        ) : null}
        <Field id="er-note" label={t("common.notes")}><Input id="er-note" value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} /></Field>
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button variant="secondary" disabled={pending} onClick={() => run(() => asRun(closeCaseAction({ caseId, version, outcome: v.outcome, note: v.note, bedId: v.outcome === "ADMITTED" ? v.bedId : undefined, idempotencyKey: key.current } as never)), () => { key.current = newIdempotencyKey(); })}>{t("er.close")}</Button>
    </div>
  );
}

export function MlcForm({ caseId, broughtBy }: { caseId: string; broughtBy: string | null }) {
  const { run, pending, error, t } = useRun();
  const [v, setV] = useState({ policeStation: "", informedTo: "", informedAt: "", broughtBy: broughtBy ?? "", incident: "", injuries: "" });
  const informedAtIso = v.informedAt ? new Date(`${v.informedAt}:00+05:30`).toISOString() : undefined;
  return (
    <div className="space-y-2">
      <Alert tone="warning">{t("er.mlcFinal")}</Alert>
      <div className="grid gap-2 sm:grid-cols-2">
        <Field id="mlc-ps" label={t("er.policeStation")}><Input id="mlc-ps" value={v.policeStation} onChange={(e) => setV({ ...v, policeStation: e.target.value })} /></Field>
        <Field id="mlc-to" label={t("er.informedTo")}><Input id="mlc-to" value={v.informedTo} onChange={(e) => setV({ ...v, informedTo: e.target.value })} /></Field>
        <Field id="mlc-at" label={t("er.informedAt")}><Input id="mlc-at" type="datetime-local" value={v.informedAt} onChange={(e) => setV({ ...v, informedAt: e.target.value })} /></Field>
        <Field id="mlc-by" label={t("er.broughtBy")}><Input id="mlc-by" value={v.broughtBy} onChange={(e) => setV({ ...v, broughtBy: e.target.value })} /></Field>
      </div>
      <Field id="mlc-inc" label={t("er.incident")} required><Textarea id="mlc-inc" value={v.incident} maxLength={4000} onChange={(e) => setV({ ...v, incident: e.target.value })} /></Field>
      <Field id="mlc-inj" label={t("er.injuries")} required><Textarea id="mlc-inj" value={v.injuries} maxLength={4000} onChange={(e) => setV({ ...v, injuries: e.target.value })} /></Field>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button disabled={pending} onClick={() => run(() => asRun(mlcAction({ caseId, ...v, informedAt: informedAtIso } as never)))}>{t("er.fileMlc")}</Button>
    </div>
  );
}

export function MlcAddendumForm({ caseId }: { caseId: string }) {
  const { run, pending, error, t } = useRun();
  const [note, setNote] = useState("");
  return (
    <div className="mt-2 space-y-2">
      <Textarea aria-label={t("er.addendum")} placeholder={t("er.addendum")} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => asRun(mlcAddendumAction({ caseId, note })), () => setNote(""))}>{t("er.addAddendum")}</Button>
    </div>
  );
}

const MON_FIELDS = ["pulse", "systolic", "diastolic", "spo2", "respRate", "temperatureC", "gcs", "fio2", "intakeMl", "outputMl"] as const;

/** One monitoring row (ER or ICU). Out-of-range values ask for a reason. */
export function MonitoringForm({ encounterId }: { encounterId: string }) {
  const { run, pending, error, t } = useRun();
  const empty = Object.fromEntries([...MON_FIELDS, "ventMode", "note"].map((k) => [k, ""])) as Record<string, string>;
  const [v, setV] = useState(empty);
  const [warnings, setWarnings] = useState<Warning[] | null>(null);
  const [reason, setReason] = useState("");
  const send = (acks: { code: string; reason: string }[]) =>
    run(() => asRun(monitoringAction({ encounterId, ...v, acknowledgedWarnings: acks } as never)), () => { setV(empty); setWarnings(null); setReason(""); }, setWarnings);
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {MON_FIELDS.map((k) => (
          <Field key={k} id={`mon-${k}`} label={t(`er.mon.${k}`)}><Input id={`mon-${k}`} inputMode="decimal" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></Field>
        ))}
        <Field id="mon-vent" label={t("er.mon.ventMode")}><Input id="mon-vent" value={v.ventMode} onChange={(e) => setV({ ...v, ventMode: e.target.value })} /></Field>
        <Field id="mon-note" label={t("common.notes")}><Input id="mon-note" value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} /></Field>
      </div>
      {warnings ? (
        <div className="space-y-2 rounded-md border-2 border-warning p-3">
          {warnings.map((w) => <Alert key={w.code} tone="warning">{t(w.message, w.params)}</Alert>)}
          <Input aria-label={t("common.reason")} placeholder={t("common.reason")} value={reason} onChange={(e) => setReason(e.target.value)} />
          <Button disabled={pending || reason.trim().length < 3} onClick={() => send(warnings.map((w) => ({ code: w.code, reason })))}>{t("common.confirm")}</Button>
        </div>
      ) : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button disabled={pending} onClick={() => send([])}>{t("common.save")}</Button>
    </div>
  );
}
