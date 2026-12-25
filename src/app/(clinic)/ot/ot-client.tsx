"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { CHECKLIST, type ChecklistPhase } from "@/modules/ot/domain/types";
import { PatientPicker } from "@/modules/patients/components/patient-picker";
import type { Warning } from "@/shared/errors";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Checkbox, Field, Input, Select, Textarea } from "@/shared/ui/form-controls";
import { newIdempotencyKey } from "@/shared/ui/use-action-form";
import { useRun, type RunResult } from "@/shared/ui/use-run";
import { searchPatientsAction } from "../patients/actions";
import { cancelSurgeryAction, checklistAction, completeSurgeryAction, consentAction, consumableAction, opNoteAction, otRoomAction, scheduleSurgeryAction, signOpNoteAction, startSurgeryAction } from "./actions";

const asRun = (p: Promise<unknown>) => p as Promise<RunResult>;
type Opt = { id: string; name: string };

export function OtRoomForm() {
  const { run, pending, error, t } = useRun();
  const [name, setName] = useState("");
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); run(() => asRun(otRoomAction({ name })), () => setName("")); }}>
      <Field id="ot-room" label={t("ot.room")}><Input id="ot-room" value={name} onChange={(e) => setName(e.target.value)} className="w-40" /></Field>
      <Button type="submit" variant="secondary" disabled={pending}>{t("ot.addRoom")}</Button>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
    </form>
  );
}

export function ScheduleSurgeryForm({ rooms, doctors, date }: { rooms: Opt[]; doctors: Opt[]; date: string }) {
  const { run, pending, error, t } = useRun();
  const [patient, setPatient] = useState<{ id: string; name: string } | null>(null);
  const [v, setV] = useState({ roomId: rooms[0]?.id ?? "", surgeonId: doctors[0]?.id ?? "", anaesthetistId: "", procedure: "", anaesthesiaType: "", date, time: "10:00", durationMinutes: "60", charge: "", emergency: false });
  const [done, setDone] = useState<{ id: string; number: string } | null>(null);
  const key = useRef(newIdempotencyKey());
  if (!rooms.length) return <p className="text-sm text-muted-foreground">{t("ot.noRooms")}</p>;
  const submit = () => {
    const start = new Date(`${v.date}T${v.time}:00+05:30`).toISOString();
    run(() => asRun(scheduleSurgeryAction({ patientId: patient?.id ?? "", roomId: v.roomId, surgeonId: v.surgeonId, anaesthetistId: v.anaesthetistId || undefined, procedure: v.procedure, anaesthesiaType: v.anaesthesiaType || undefined, emergency: v.emergency, start, durationMinutes: Number(v.durationMinutes), charge: v.charge || undefined, idempotencyKey: key.current } as never)), (d) => {
      key.current = newIdempotencyKey();
      setDone(d as { id: string; number: string });
      setPatient(null);
    });
  };
  return (
    <div className="space-y-2">
      {patient ? <p className="flex items-center gap-2"><strong>{patient.name}</strong> <Button size="sm" variant="ghost" onClick={() => setPatient(null)}>{t("common.change")}</Button></p> : <PatientPicker search={(i) => searchPatientsAction(i as never)} onPick={(p) => setPatient({ id: p.id, name: p.name })} />}
      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
        <Field id="ot-proc" label={t("ot.procedure")} required><Input id="ot-proc" value={v.procedure} onChange={(e) => setV({ ...v, procedure: e.target.value })} /></Field>
        <Field id="ot-room-s" label={t("ot.room")}><Select id="ot-room-s" value={v.roomId} onChange={(e) => setV({ ...v, roomId: e.target.value })}>{rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select></Field>
        <Field id="ot-surgeon" label={t("ot.surgeon")}><Select id="ot-surgeon" value={v.surgeonId} onChange={(e) => setV({ ...v, surgeonId: e.target.value })}>{doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>
        <Field id="ot-anaes" label={t("ot.anaesthetist")}><Select id="ot-anaes" value={v.anaesthetistId} onChange={(e) => setV({ ...v, anaesthetistId: e.target.value })}><option value="">—</option>{doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>
        <Field id="ot-atype" label={t("ot.anaesthesiaType")}><Input id="ot-atype" value={v.anaesthesiaType} onChange={(e) => setV({ ...v, anaesthesiaType: e.target.value })} /></Field>
        <Field id="ot-date" label={t("common.date")}><Input id="ot-date" type="date" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} /></Field>
        <Field id="ot-time" label={t("common.time")}><Input id="ot-time" type="time" value={v.time} onChange={(e) => setV({ ...v, time: e.target.value })} /></Field>
        <Field id="ot-dur" label={t("ot.duration")}><Input id="ot-dur" inputMode="numeric" value={v.durationMinutes} onChange={(e) => setV({ ...v, durationMinutes: e.target.value })} /></Field>
        <Field id="ot-charge" label={t("ot.charge")}><Input id="ot-charge" inputMode="decimal" value={v.charge} onChange={(e) => setV({ ...v, charge: e.target.value })} /></Field>
      </div>
      <label className="flex items-center gap-2 text-sm"><Checkbox checked={v.emergency} onChange={(e) => setV({ ...v, emergency: e.target.checked })} /> {t("ot.emergency")}</label>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {done ? <Alert tone="success"><Link className="underline" href={`/ot/${done.id}`}>{done.number} →</Link></Alert> : null}
      <Button disabled={!patient || pending} onClick={submit}>{t("ot.schedule")}</Button>
    </div>
  );
}

export function ChecklistForm({ surgeryId, version, phase, items, disabled }: { surgeryId: string; version: number; phase: ChecklistPhase; items: Record<string, boolean>; disabled: boolean }) {
  const { run, pending, error, t } = useRun();
  const [v, setV] = useState<Record<string, boolean>>(() => Object.fromEntries(CHECKLIST[phase].map((k) => [k, items[k] === true])));
  return (
    <fieldset className="space-y-1" disabled={disabled}>
      <legend className="font-semibold">{t(`ot.phase.${phase}`)}</legend>
      {CHECKLIST[phase].map((k) => (
        <label key={k} className="flex items-center gap-2 text-sm"><Checkbox checked={v[k] ?? false} onChange={(e) => setV({ ...v, [k]: e.target.checked })} /> {t(`ot.check.${k}`)}</label>
      ))}
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      {!disabled ? <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => asRun(checklistAction({ surgeryId, version, phase, items: v })))}>{t("common.save")}</Button> : null}
    </fieldset>
  );
}

export function ConsentForm({ surgeryId, version, text, textVersion }: { surgeryId: string; version: number; text: string; textVersion: string }) {
  const { run, pending, error, t } = useRun();
  const [v, setV] = useState({ consentBy: "", relation: "Self", witness: "" });
  return (
    <div className="space-y-2">
      <blockquote className="whitespace-pre-wrap rounded-md bg-muted p-3 text-sm">{text}<span className="mt-1 block text-xs text-muted-foreground">{t("ot.consentVersion")}: {textVersion}</span></blockquote>
      <div className="grid gap-2 sm:grid-cols-3">
        <Field id="cn-by" label={t("ot.consentBy")} required><Input id="cn-by" value={v.consentBy} onChange={(e) => setV({ ...v, consentBy: e.target.value })} /></Field>
        <Field id="cn-rel" label={t("ot.relation")} required><Input id="cn-rel" value={v.relation} onChange={(e) => setV({ ...v, relation: e.target.value })} /></Field>
        <Field id="cn-wit" label={t("ot.witness")}><Input id="cn-wit" value={v.witness} onChange={(e) => setV({ ...v, witness: e.target.value })} /></Field>
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button variant="secondary" disabled={pending} onClick={() => run(() => asRun(consentAction({ surgeryId, version, ...v })))}>{t("ot.recordConsent")}</Button>
    </div>
  );
}

/** Start: the server decides whether an override is allowed; this form collects the reasons it asks for. */
export function StartSurgeryForm({ surgeryId, version, needsOverride, emergency }: { surgeryId: string; version: number; needsOverride: boolean; emergency: boolean }) {
  const { run, pending, error, t } = useRun();
  const [overrideReason, setOverride] = useState("");
  const [warnings, setWarnings] = useState<Warning[] | null>(null);
  const [reason, setReason] = useState("");
  if (needsOverride && !emergency) return <Alert tone="warning">{t("v.ot.checklistIncomplete")}</Alert>;
  const go = (acks: { code: string; reason: string }[]) => run(() => asRun(startSurgeryAction({ surgeryId, version, overrideReason: overrideReason || undefined, acknowledgedWarnings: acks })), () => setWarnings(null), setWarnings);
  return (
    <div className="space-y-2">
      {needsOverride ? (
        <>
          <Alert tone="danger">{t("ot.overrideHint")}</Alert>
          <Field id="ot-override" label={t("ot.overrideReason")}><Input id="ot-override" value={overrideReason} onChange={(e) => setOverride(e.target.value)} /></Field>
        </>
      ) : null}
      {warnings ? (
        <div className="space-y-2 rounded-md border-2 border-warning p-3">
          {warnings.map((w) => <Alert key={w.code} tone="warning">{t(w.message, w.params)}</Alert>)}
          <Input aria-label={t("common.reason")} placeholder={t("common.reason")} value={reason} onChange={(e) => setReason(e.target.value)} />
          <Button disabled={pending || reason.trim().length < 3} onClick={() => go(warnings.map((w) => ({ code: w.code, reason })))}>{t("common.confirm")}</Button>
        </div>
      ) : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button size="lg" variant={needsOverride ? "danger" : "primary"} disabled={pending} onClick={() => go([])}>{t("ot.start")}</Button>
    </div>
  );
}

export function ConsumableForm({ surgeryId }: { surgeryId: string }) {
  const { run, pending, error, t } = useRun();
  const [v, setV] = useState({ itemName: "", quantity: "1", unitPrice: "" });
  return (
    <form className="grid gap-2 sm:grid-cols-4" onSubmit={(e) => { e.preventDefault(); run(() => asRun(consumableAction({ surgeryId, itemName: v.itemName, quantity: Number(v.quantity), unitPrice: v.unitPrice } as never)), () => setV({ itemName: "", quantity: "1", unitPrice: "" })); }}>
      <Input aria-label={t("ot.item")} placeholder={t("ot.item")} value={v.itemName} onChange={(e) => setV({ ...v, itemName: e.target.value })} className="sm:col-span-2" />
      <Input aria-label={t("bill.qty")} inputMode="numeric" value={v.quantity} onChange={(e) => setV({ ...v, quantity: e.target.value })} />
      <Input aria-label={t("bill.price")} placeholder={t("bill.price")} inputMode="decimal" value={v.unitPrice} onChange={(e) => setV({ ...v, unitPrice: e.target.value })} />
      <Button type="submit" size="sm" variant="secondary" disabled={pending}>{t("ot.addItem")}</Button>
      {error ? <p role="alert" className="text-sm text-danger sm:col-span-4">{error}</p> : null}
    </form>
  );
}

export function OpNoteForm({ surgeryId, version, note, signed, canSign }: { surgeryId: string; version: number; note: string; signed: boolean; canSign: boolean }) {
  const { run, pending, error, t } = useRun();
  const [v, setV] = useState(note);
  if (signed) return <div><p className="whitespace-pre-wrap text-sm">{note}</p><Alert tone="success" className="mt-2">{t("rx.signed")}</Alert></div>;
  return (
    <div className="space-y-2">
      <Textarea aria-label={t("ot.opNote")} value={v} maxLength={10_000} onChange={(e) => setV(e.target.value)} className="min-h-32" />
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => asRun(opNoteAction({ surgeryId, version, note: v })))}>{t("common.save")}</Button>
        {canSign && note ? <Button size="sm" disabled={pending || v !== note} onClick={() => run(() => asRun(signOpNoteAction({ surgeryId, version })))}>{t("ot.signNote")}</Button> : null}
      </div>
    </div>
  );
}

export function CompleteSurgeryButton({ surgeryId, version }: { surgeryId: string; version: number }) {
  const { run, pending, error, t } = useRun();
  return (
    <div className="space-y-1">
      <Button disabled={pending} onClick={() => run(() => asRun(completeSurgeryAction({ surgeryId, version })))}>{t("ot.complete")}</Button>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
    </div>
  );
}

export function CancelSurgeryForm({ surgeryId, version }: { surgeryId: string; version: number }) {
  const { run, pending, error, t } = useRun();
  const [reason, setReason] = useState("");
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Field id="ot-cancel" label={t("common.reason")}><Input id="ot-cancel" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      <Button variant="ghost" disabled={pending || reason.trim().length < 3} onClick={() => run(() => asRun(cancelSurgeryAction({ surgeryId, version, reason })))}>{t("ot.cancel")}</Button>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
    </div>
  );
}
