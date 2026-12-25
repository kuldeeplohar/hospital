"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { PatientPicker } from "@/modules/patients/components/patient-picker";
import type { Warning } from "@/shared/errors";
import { useI18n } from "@/shared/i18n/client";
import { formatPaise } from "@/shared/money";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Checkbox, Field, Input, Select } from "@/shared/ui/form-controls";
import { newIdempotencyKey } from "@/shared/ui/use-action-form";
import { searchPatientsAction } from "../patients/actions";
import { ackCriticalAction, addRangeAction, approveLabAction, approveRangeAction, collectAction, deliverLabAction, labOrderAction, resultAction, saveTestAction } from "./actions";

export function NewLabOrder({ tests }: { tests: { id: string; name: string; price: number }[] }) {
  const { t } = useI18n();
  const router = useRouter();
  const [patient, setPatient] = useState<{ id: string; name: string } | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [pending, start] = useTransition();
  const key = useRef(newIdempotencyKey());
  return (
    <div className="space-y-3">
      {patient ? <p><strong>{patient.name}</strong> <Button size="sm" variant="ghost" onClick={() => setPatient(null)}>{t("common.edit")}</Button></p> : <PatientPicker search={(i) => searchPatientsAction(i as never)} onPick={(p) => setPatient({ id: p.id, name: p.name })} />}
      <div className="flex flex-wrap gap-x-4">
        {tests.map((x) => <label key={x.id} className="inline-flex min-h-11 items-center gap-2"><Checkbox checked={selected.includes(x.id)} onChange={(e) => setSelected((s) => (e.target.checked ? [...s, x.id] : s.filter((y) => y !== x.id)))} />{x.name} <span className="text-sm text-muted-foreground">{formatPaise(x.price)}</span></label>)}
      </div>
      {msg ? <Alert tone={msg.tone}>{msg.text}</Alert> : null}
      <Button disabled={!patient || !selected.length || pending} onClick={() => start(async () => {
        const r = await labOrderAction({ patientId: patient!.id, testIds: selected, idempotencyKey: key.current });
        if (r.ok) { key.current = newIdempotencyKey(); setSelected([]); setMsg({ tone: "success", text: (r.data as { number: string }).number }); router.refresh(); } else setMsg({ tone: "danger", text: t(r.error.message) });
      })}>{t("lab.order")}</Button>
    </div>
  );
}

export function CollectSample({ orderId, tests }: { orderId: string; tests: { id: string; name: string }[] }) {
  const { t } = useI18n();
  const router = useRouter();
  const [selected, setSelected] = useState(tests.map((x) => x.id));
  const [sampleType, setType] = useState("Blood");
  const [barcode, setBarcode] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!tests.length) return <p className="text-sm text-muted-foreground">{t("lab.allCollected")}</p>;
  return (
    <div className="flex flex-wrap items-end gap-3">
      {tests.map((x) => <label key={x.id} className="inline-flex min-h-11 items-center gap-2"><Checkbox checked={selected.includes(x.id)} onChange={(e) => setSelected((s) => (e.target.checked ? [...s, x.id] : s.filter((y) => y !== x.id)))} />{x.name}</label>)}
      <Field id="st" label={t("lab.sampleType")}><Input id="st" value={sampleType} onChange={(e) => setType(e.target.value)} className="w-32" /></Field>
      <Button disabled={pending || !selected.length} onClick={() => start(async () => { const r = await collectAction({ orderId, orderTestIds: selected, sampleType }); if (r.ok) { setBarcode(r.data.barcode); router.refresh(); } })}>{t("lab.collect")}</Button>
      {barcode ? <p className="font-mono text-lg">{t("lab.barcode")}: <strong>{barcode}</strong></p> : null}
    </div>
  );
}

export function ResultEntry({ orderTestId, valueType, options, critical }: { orderTestId: string; valueType: string; options: string[]; critical: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const [value, setValue] = useState(valueType === "OPTION" ? (options[0] ?? "") : "");
  const [warnings, setWarnings] = useState<Warning[] | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = (acks: { code: string; reason: string }[] = []) => start(async () => {
    setError(null);
    const r = await resultAction({ orderTestId, value, acknowledgedWarnings: acks });
    if (r.ok) { setWarnings(null); router.refresh(); return; }
    if (r.error.code === "WARNINGS_REQUIRE_REASON" && r.error.warnings) { setWarnings(r.error.warnings); return; }
    setError(t(r.error.fieldErrors?.value?.[0] ?? r.error.message));
  });
  return (
    <div className="mt-1 space-y-1">
      <div className="flex gap-1">
        {valueType === "OPTION" ? (
          <Select aria-label={t("lab.result")} value={value} onChange={(e) => setValue(e.target.value)} className="w-40">{options.map((o) => <option key={o}>{o}</option>)}</Select>
        ) : <Input aria-label={t("lab.result")} value={value} inputMode={valueType === "NUMBER" ? "decimal" : "text"} onChange={(e) => setValue(e.target.value)} className="w-32" />}
        <Button size="sm" variant="secondary" disabled={pending || !value.trim()} onClick={() => save()}>{t("common.save")}</Button>
        {critical ? <Button size="sm" variant="danger" disabled={pending} onClick={() => start(async () => { await ackCriticalAction({ orderTestId }); router.refresh(); })}>{t("lab.ackCritical")}</Button> : null}
      </div>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      {warnings ? (
        <div className="space-y-1 rounded-md border border-warning p-2">
          {warnings.map((w) => <Alert key={w.code} tone={w.code === "CRITICAL_VALUE" ? "danger" : "warning"}>{t(w.message, w.params)}</Alert>)}
          <Input aria-label={t("common.reason")} placeholder={t("common.reason")} value={reason} onChange={(e) => setReason(e.target.value)} />
          <Button size="sm" disabled={reason.trim().length < 3 || pending} onClick={() => save(warnings.map((w) => ({ code: w.code, reason })))}>{t("common.confirm")}</Button>
        </div>
      ) : null}
    </div>
  );
}

export function ApproveLab({ orderId, version }: { orderId: string; version: number }) {
  const { t } = useI18n();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button size="lg" disabled={pending} onClick={() => start(async () => { const r = await approveLabAction({ orderId, version }); if (!r.ok) setError(t(r.error.message)); router.refresh(); })}>{t("lab.approve")}</Button>
    </div>
  );
}

export function DeliverLab({ orderId }: { orderId: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button disabled={pending} onClick={() => start(async () => { const r = await deliverLabAction({ orderId, channel: "WHATSAPP" }); setDone(r.ok); router.refresh(); })}>{t("lab.sendWhatsApp")}</Button>
      {done ? <span className="text-success">{t("lab.sent")}</span> : null}
    </div>
  );
}

export function TestForm() {
  const { t } = useI18n();
  const router = useRouter();
  const [v, setV] = useState({ code: "", name: "", sampleType: "Blood", valueType: "NUMBER", unit: "", options: "", price: "" });
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [pending, start] = useTransition();
  const err = (k: string) => (errors[k]?.[0] ? t(errors[k]![0]!) : undefined);
  return (
    <form className="grid gap-2 sm:grid-cols-4" onSubmit={(e) => { e.preventDefault(); start(async () => {
      const r = await saveTestAction({ ...v, options: v.options.split(",").map((x) => x.trim()).filter(Boolean), active: true } as never);
      if (r.ok) { setV({ ...v, code: "", name: "", options: "", price: "" }); setErrors({}); router.refresh(); } else setErrors(r.error.fieldErrors ?? { code: [r.error.message] });
    }); }}>
      <Field id="lt-code" label={t("bill.code")} error={err("code")} required><Input id="lt-code" value={v.code} onChange={(e) => setV({ ...v, code: e.target.value })} /></Field>
      <Field id="lt-name" label={t("common.name")} error={err("name")} required><Input id="lt-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
      <Field id="lt-sample" label={t("lab.sampleType")}><Input id="lt-sample" value={v.sampleType} onChange={(e) => setV({ ...v, sampleType: e.target.value })} /></Field>
      <Field id="lt-type" label={t("patient.kind")}><Select id="lt-type" value={v.valueType} onChange={(e) => setV({ ...v, valueType: e.target.value })}><option value="NUMBER">Number</option><option value="TEXT">Text</option><option value="OPTION">Option</option></Select></Field>
      <Field id="lt-unit" label={t("lab.unit")}><Input id="lt-unit" value={v.unit} onChange={(e) => setV({ ...v, unit: e.target.value })} /></Field>
      <Field id="lt-opts" label={t("lab.options")} error={err("options")}><Input id="lt-opts" value={v.options} placeholder="Positive, Negative" onChange={(e) => setV({ ...v, options: e.target.value })} /></Field>
      <Field id="lt-price" label={t("bill.price")} error={err("price")} required><Input id="lt-price" inputMode="decimal" value={v.price} onChange={(e) => setV({ ...v, price: e.target.value })} /></Field>
      <div className="flex items-end"><Button type="submit" disabled={pending}>{t("common.add")}</Button></div>
    </form>
  );
}

export function RangeTools({ testId, ranges, canEdit, canApprove }: { testId: string; ranges: { id: string; text: string; approved: boolean }[]; canEdit: boolean; canApprove: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const [v, setV] = useState({ gender: "", minAgeYears: "0", maxAgeYears: "120", low: "", high: "", criticalLow: "", criticalHigh: "" });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="mt-1 space-y-1">
      <ul>{ranges.map((r) => <li key={r.id} className="flex flex-wrap items-center gap-2">{r.text} {r.approved ? <span className="text-success">✓ {t("lab.approved")}</span> : canApprove ? <Button size="sm" variant="secondary" disabled={pending} onClick={() => start(async () => { await approveRangeAction({ rangeId: r.id, testId }); router.refresh(); })}>{t("settings.approve")}</Button> : <span className="text-warning">{t("privacy.pending")}</span>}</li>)}</ul>
      {canEdit ? (
        <form className="flex flex-wrap items-end gap-1" onSubmit={(e) => { e.preventDefault(); start(async () => { setError(null); const r = await addRangeAction({ testId, ...v } as never); if (!r.ok) setError(t(Object.values(r.error.fieldErrors ?? {})[0]?.[0] ?? r.error.message)); else router.refresh(); }); }}>
          {(["low", "high", "criticalLow", "criticalHigh"] as const).map((k) => <Input key={k} aria-label={t(`lab.${k}`)} placeholder={t(`lab.${k}`)} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} className="w-24" inputMode="decimal" />)}
          <Button size="sm" type="submit" variant="secondary" disabled={pending}>{t("lab.addRange")}</Button>
          {error ? <span role="alert" className="text-sm text-danger">{error}</span> : null}
        </form>
      ) : null}
    </div>
  );
}
