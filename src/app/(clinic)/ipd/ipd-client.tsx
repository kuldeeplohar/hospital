"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { PatientPicker } from "@/modules/patients/components/patient-picker";
import type { Warning } from "@/shared/errors";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Field, Input, Select, Textarea } from "@/shared/ui/form-controls";
import { newIdempotencyKey } from "@/shared/ui/use-action-form";
import { searchPatientsAction } from "../patients/actions";
import { admitAction, bedAction, bedStatusAction, dischargeAction, marAction, medOrderAction, noteAction, signSummaryAction, stopMedAction, summaryAction, transferAction, wardAction } from "./actions";

type Res = { ok: true; data: unknown } | { ok: false; error: { code: string; message: string; params?: Record<string, string | number>; fieldErrors?: Record<string, string[]>; warnings?: Warning[] } };

function useRun() {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<Res>, onOk?: (d: unknown) => void) => start(async () => {
    setError(null);
    const r = await fn();
    if (r.ok) { onOk?.(r.data); router.refresh(); }
    else setError(t(Object.values(r.error.fieldErrors ?? {})[0]?.[0] ?? r.error.message, r.error.params));
  });
  return { run, pending, error, t };
}

export function WardBedForm({ wards }: { wards: { id: string; name: string }[] }) {
  const { run, pending, error, t } = useRun();
  const [w, setW] = useState({ name: "", type: "GENERAL", dailyCharge: "" });
  const [b, setB] = useState({ wardId: wards[0]?.id ?? "", code: "" });
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); run(() => wardAction(w as never) as Promise<Res>, () => setW({ name: "", type: "GENERAL", dailyCharge: "" })); }}>
        <Field id="wd-name" label={t("ipd.ward")} required><Input id="wd-name" value={w.name} onChange={(e) => setW({ ...w, name: e.target.value })} /></Field>
        <Field id="wd-type" label={t("patient.kind")}><Select id="wd-type" value={w.type} onChange={(e) => setW({ ...w, type: e.target.value })}>{["GENERAL", "SEMI_PRIVATE", "PRIVATE", "ICU", "NICU", "EMERGENCY"].map((x) => <option key={x}>{x}</option>)}</Select></Field>
        <Field id="wd-charge" label={t("ipd.dailyCharge")} required><Input id="wd-charge" inputMode="decimal" value={w.dailyCharge} onChange={(e) => setW({ ...w, dailyCharge: e.target.value })} className="w-28" /></Field>
        <Button type="submit" variant="secondary" disabled={pending}>{t("ipd.addWard")}</Button>
      </form>
      {wards.length ? (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); run(() => bedAction(b as never) as Promise<Res>, () => setB({ ...b, code: "" })); }}>
          <Field id="bd-ward" label={t("ipd.ward")}><Select id="bd-ward" value={b.wardId} onChange={(e) => setB({ ...b, wardId: e.target.value })}>{wards.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
          <Field id="bd-code" label={t("ipd.bed")} required><Input id="bd-code" value={b.code} onChange={(e) => setB({ ...b, code: e.target.value })} className="w-28" /></Field>
          <Button type="submit" variant="secondary" disabled={pending}>{t("ipd.addBed")}</Button>
        </form>
      ) : null}
      {error ? <Alert tone="danger" className="lg:col-span-2">{error}</Alert> : null}
    </div>
  );
}

export function BedStatusButton({ bedId, version, status }: { bedId: string; version: number; status: string }) {
  const { run, pending, t } = useRun();
  const next = status === "AVAILABLE" ? "BLOCKED" : "AVAILABLE";
  return <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => bedStatusAction({ bedId, version, status: next }) as Promise<Res>)}>{next === "AVAILABLE" ? t("ipd.markReady") : t("ipd.block")}</Button>;
}

export function AdmitForm({ beds }: { beds: { id: string; label: string }[] }) {
  const { run, pending, error, t } = useRun();
  const [patient, setPatient] = useState<{ id: string; name: string } | null>(null);
  const [v, setV] = useState({ bedId: beds[0]?.id ?? "", reason: "", advance: "", advanceMode: "CASH", advanceReference: "" });
  const [done, setDone] = useState<{ id: string; number: string } | null>(null);
  const key = useRef(newIdempotencyKey());
  if (!beds.length) return <p className="text-sm text-muted-foreground">{t("ipd.noFreeBeds")}</p>;
  return (
    <div className="space-y-2">
      {patient ? <p><strong>{patient.name}</strong></p> : <PatientPicker search={(i) => searchPatientsAction(i as never)} onPick={(p) => setPatient({ id: p.id, name: p.name })} />}
      <div className="grid gap-2 sm:grid-cols-4">
        <Field id="ad-bed" label={t("ipd.bed")}><Select id="ad-bed" value={v.bedId} onChange={(e) => setV({ ...v, bedId: e.target.value })}>{beds.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</Select></Field>
        <Field id="ad-reason" label={t("common.reason")}><Input id="ad-reason" value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} /></Field>
        <Field id="ad-adv" label={t("ipd.advance")}><Input id="ad-adv" inputMode="decimal" value={v.advance} onChange={(e) => setV({ ...v, advance: e.target.value })} /></Field>
        <Field id="ad-mode" label={t("bill.mode")}><Select id="ad-mode" value={v.advanceMode} onChange={(e) => setV({ ...v, advanceMode: e.target.value })}>{["CASH", "UPI", "CARD", "BANK"].map((m) => <option key={m} value={m}>{t(`bill.modes.${m}`)}</option>)}</Select></Field>
        {v.advanceMode === "UPI" || v.advanceMode === "CARD" ? <Field id="ad-ref" label={t("bill.reference")}><Input id="ad-ref" value={v.advanceReference} onChange={(e) => setV({ ...v, advanceReference: e.target.value })} /></Field> : null}
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {done ? <Alert tone="success"><Link className="underline" href={`/ipd/${done.id}`}>{done.number}</Link></Alert> : null}
      <Button disabled={!patient || pending} onClick={() => run(() => admitAction({ patientId: patient!.id, bedId: v.bedId, reason: v.reason, advance: v.advance || undefined, advanceMode: v.advanceMode, advanceReference: v.advanceReference, idempotencyKey: key.current } as never) as Promise<Res>, (d) => { key.current = newIdempotencyKey(); setDone(d as { id: string; number: string }); setPatient(null); })}>{t("ipd.admit")}</Button>
    </div>
  );
}

export function TransferForm({ admissionId, beds }: { admissionId: string; beds: { id: string; label: string }[] }) {
  const { run, pending, error, t } = useRun();
  const [toBedId, setBed] = useState(beds[0]?.id ?? "");
  if (!beds.length) return null;
  return (
    <div className="mt-2 flex flex-wrap items-end gap-2">
      <Field id="tr-bed" label={t("ipd.transferTo")}><Select id="tr-bed" value={toBedId} onChange={(e) => setBed(e.target.value)}>{beds.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</Select></Field>
      <Button variant="secondary" disabled={pending} onClick={() => run(() => transferAction({ admissionId, toBedId }) as Promise<Res>)}>{t("ipd.transfer")}</Button>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
    </div>
  );
}

export function MedOrderForm({ admissionId }: { admissionId: string }) {
  const { run, pending, error, t } = useRun();
  const [v, setV] = useState({ medicineName: "", dose: "", route: "Oral", times: "08:00, 20:00", instructions: "" });
  return (
    <form className="grid gap-2 sm:grid-cols-5" onSubmit={(e) => { e.preventDefault(); run(() => medOrderAction({ admissionId, ...v, times: v.times.split(",").map((x) => x.trim()).filter(Boolean) } as never) as Promise<Res>, () => setV({ ...v, medicineName: "", dose: "" })); }}>
      <Input aria-label={t("rx.medicine")} placeholder={t("rx.medicine")} value={v.medicineName} onChange={(e) => setV({ ...v, medicineName: e.target.value })} className="sm:col-span-2" />
      <Input aria-label={t("rx.dose")} placeholder={t("rx.dose")} value={v.dose} onChange={(e) => setV({ ...v, dose: e.target.value })} />
      <Input aria-label={t("rx.route")} placeholder={t("rx.route")} value={v.route} onChange={(e) => setV({ ...v, route: e.target.value })} />
      <Input aria-label={t("ipd.times")} placeholder="08:00, 20:00" value={v.times} onChange={(e) => setV({ ...v, times: e.target.value })} />
      <Button type="submit" size="sm" disabled={pending}>{t("ipd.order")}</Button>
      {error ? <p role="alert" className="text-sm text-danger sm:col-span-5">{error}</p> : null}
    </form>
  );
}

export function StopMed({ orderId, admissionId }: { orderId: string; admissionId: string }) {
  const { run, pending, t } = useRun();
  return <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => stopMedAction({ orderId, admissionId }) as Promise<Res>)}>{t("ipd.stop")}</Button>;
}

export function MarButton({ orderId, scheduledAt }: { orderId: string; scheduledAt: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const record = (status: "GIVEN" | "MISSED" | "REFUSED") => start(async () => {
    setError(null);
    const reason = status === "GIVEN" ? undefined : (window.prompt(t("common.reason")) ?? undefined);
    let r = await marAction({ orderId, scheduledAt, status, reason, acknowledgedWarnings: [] } as never);
    if (!r.ok && r.error.code === "WARNINGS_REQUIRE_REASON") {
      const why = window.prompt(t(r.error.warnings?.[0]?.message ?? "common.reason", r.error.warnings?.[0]?.params));
      if (!why) return;
      r = await marAction({ orderId, scheduledAt, status, reason, acknowledgedWarnings: (r.error.warnings ?? []).map((w) => ({ code: w.code, reason: why })) } as never);
    }
    if (!r.ok) setError(t(Object.values(r.error.fieldErrors ?? {})[0]?.[0] ?? r.error.message));
    router.refresh();
  });
  return (
    <span className="flex flex-wrap items-center gap-1">
      <Button size="sm" disabled={pending} onClick={() => record("GIVEN")}>{t("ipd.given")}</Button>
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => record("REFUSED")}>{t("ipd.refused")}</Button>
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => record("MISSED")}>{t("ipd.missed")}</Button>
      {error ? <span role="alert" className="text-sm text-danger">{error}</span> : null}
    </span>
  );
}

export function NoteForm({ admissionId }: { admissionId: string }) {
  const { run, pending, error, t } = useRun();
  const [v, setV] = useState({ kind: "NOTE", note: "" });
  return (
    <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); run(() => noteAction({ admissionId, ...v } as never) as Promise<Res>, () => setV({ ...v, note: "" })); }}>
      <Select aria-label={t("patient.kind")} value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value })} className="w-40"><option value="NOTE">{t("ipd.note")}</option><option value="HANDOVER">{t("ipd.handover")}</option></Select>
      <Textarea aria-label={t("ipd.note")} value={v.note} maxLength={4000} onChange={(e) => setV({ ...v, note: e.target.value })} />
      <Button type="submit" size="sm" disabled={pending}>{t("common.save")}</Button>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
    </form>
  );
}

type Summary = { diagnosis: string | null; courseInHospital: string | null; procedures: string | null; conditionAtDischarge: string | null; medicationsAdvice: string | null; followUp: string | null; status: string; signedAt: string | null; version: number };

export function SummaryForm({ admissionId, summary, canEdit, canSign }: { admissionId: string; summary: Summary | null; canEdit: boolean; canSign: boolean }) {
  const { run, pending, error, t } = useRun();
  const fields = ["diagnosis", "courseInHospital", "procedures", "conditionAtDischarge", "medicationsAdvice", "followUp"] as const;
  const [v, setV] = useState(() => Object.fromEntries(fields.map((k) => [k, summary?.[k] ?? ""])) as Record<(typeof fields)[number], string>);
  const signed = summary?.status === "SIGNED";
  return (
    <div className="space-y-2">
      {fields.map((k) => (
        <Field key={k} id={`ds-${k}`} label={t(`ipd.ds.${k}`)}>
          <Textarea id={`ds-${k}`} value={v[k]} disabled={signed || !canEdit} onChange={(e) => setV({ ...v, [k]: e.target.value })} className="min-h-16" />
        </Field>
      ))}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {signed ? <Alert tone="success">{t("rx.signed")}</Alert> : canEdit ? (
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => summaryAction({ admissionId, ...v }) as Promise<Res>)}>{t("common.save")}</Button>
          {summary && canSign ? <Button size="sm" disabled={pending} onClick={() => run(() => signSummaryAction({ admissionId, version: summary.version }) as Promise<Res>)}>{t("ipd.signSummary")}</Button> : null}
        </div>
      ) : null}
    </div>
  );
}

export function DischargeButton({ admissionId }: { admissionId: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [warnings, setWarnings] = useState<Warning[] | null>(null);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string; invoiceId?: string | null } | null>(null);
  const [pending, start] = useTransition();
  const go = (acks: { code: string; reason: string }[] = []) => start(async () => {
    const r = await dischargeAction({ admissionId, acknowledgedWarnings: acks });
    if (r.ok) { setWarnings(null); setMsg({ tone: "success", text: t("ipd.discharged"), invoiceId: r.data.invoiceId }); router.refresh(); return; }
    if (r.error.code === "WARNINGS_REQUIRE_REASON" && r.error.warnings) { setWarnings(r.error.warnings); return; }
    setMsg({ tone: "danger", text: t(r.error.message) });
  });
  return (
    <div className="space-y-2">
      {warnings ? (
        <div className="space-y-2 rounded-md border-2 border-warning p-3">
          {warnings.map((w) => <Alert key={w.code} tone="warning">{t(w.message, w.params)}</Alert>)}
          <Input aria-label={t("common.reason")} placeholder={t("common.reason")} value={reason} onChange={(e) => setReason(e.target.value)} />
          <Button disabled={pending || reason.trim().length < 3} onClick={() => go(warnings.map((w) => ({ code: w.code, reason })))}>{t("common.confirm")}</Button>
        </div>
      ) : null}
      {msg ? <Alert tone={msg.tone}>{msg.text} {msg.invoiceId ? <Link className="underline" href={`/billing/${msg.invoiceId}`}>{t("bill.invoice")} →</Link> : null}</Alert> : null}
      <Button size="lg" variant="danger" disabled={pending} onClick={() => go()}>{t("ipd.discharge")}</Button>
    </div>
  );
}
