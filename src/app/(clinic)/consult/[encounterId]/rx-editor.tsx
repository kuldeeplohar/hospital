"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import type { MedicineTemplate, Prescription } from "@/modules/prescriptions/domain/types";
import type { Warning } from "@/shared/errors";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Field, Input, Select, Textarea } from "@/shared/ui/form-controls";
import { amendRxAction, finishConsultAction, issueCertificateAction, saveRxDraftAction, saveTemplateAction, signRxAction } from "../actions";

type Item = { medicineName: string; dose: string; frequency: string; durationDays: string; route: string; instructions: string };
type Lab = { testName: string; notes: string };
type State = { complaints: string; findings: string; diagnosis: string; advice: string; clinicalNotes: string; followUpDate: string; items: Item[]; labOrders: Lab[] };

const emptyItem: Item = { medicineName: "", dose: "", frequency: "", durationDays: "", route: "", instructions: "" };

function toPayload(s: State) {
  return {
    complaints: s.complaints, findings: s.findings, diagnosis: s.diagnosis, advice: s.advice, clinicalNotes: s.clinicalNotes, followUpDate: s.followUpDate,
    // Incomplete rows are kept on screen but not saved until complete.
    items: s.items.filter((i) => i.medicineName.trim() && i.dose.trim() && i.frequency.trim() && Number(i.durationDays) > 0).map((i) => ({ ...i, durationDays: Number(i.durationDays) })),
    labOrders: s.labOrders.filter((l) => l.testName.trim()),
  };
}

export function RxEditor({ rx, templates, canSign }: { rx: Prescription; templates: MedicineTemplate[]; canSign: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const [state, setState] = useState<State>({
    complaints: rx.complaints ?? "", findings: rx.findings ?? "", diagnosis: rx.diagnosis ?? "", advice: rx.advice ?? "", clinicalNotes: rx.clinicalNotes ?? "",
    followUpDate: rx.followUpDate ?? "",
    items: rx.items.length ? rx.items.map((i) => ({ medicineName: i.medicineName, dose: i.dose, frequency: i.frequency, durationDays: String(i.durationDays), route: i.route ?? "", instructions: i.instructions ?? "" })) : [{ ...emptyItem }],
    labOrders: rx.labOrders.map((l) => ({ testName: l.testName, notes: l.notes ?? "" })),
  });
  const version = useRef(rx.version);
  const dirty = useRef(false);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<Warning[] | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const [templateName, setTemplateName] = useState("");

  const save = useCallback(async (s: State) => {
    setStatus("saving");
    const r = await saveRxDraftAction({ prescriptionId: rx.id, version: version.current, ...toPayload(s) } as never);
    if (r.ok) {
      version.current = r.data.version;
      dirty.current = false;
      setErrors({});
      setStatus("saved");
      return true;
    }
    setErrors(r.error.fieldErrors ?? {});
    setMessage(t(r.error.message));
    setStatus("error");
    return false;
  }, [rx.id, t]);

  // Autosave 1.5 s after the last change.
  useEffect(() => {
    if (!dirty.current) return;
    const timer = setTimeout(() => void save(state), 1500);
    return () => clearTimeout(timer);
  }, [state, save]);

  const update = (patch: Partial<State>) => {
    dirty.current = true;
    setState((s) => ({ ...s, ...patch }));
  };
  const setItem = (i: number, patch: Partial<Item>) => update({ items: state.items.map((x, n) => (n === i ? { ...x, ...patch } : x)) });
  const err = (k: string) => (errors[k]?.[0] ? t(errors[k]![0]!) : undefined);

  const sign = (acks: { code: string; reason: string }[] = []) =>
    start(async () => {
      setMessage(null);
      if (dirty.current && !(await save(state))) return;
      const r = await signRxAction({ prescriptionId: rx.id, version: version.current, acknowledgedWarnings: acks });
      if (r.ok) { router.refresh(); return; }
      if (r.error.code === "WARNINGS_REQUIRE_REASON" && r.error.warnings) { setWarnings(r.error.warnings); return; }
      setMessage(t(r.error.message, r.error.params));
    });

  return (
    <div className="space-y-3">
      <p aria-live="polite" className="text-right text-sm text-muted-foreground">{status === "saving" ? t("rx.saving") : status === "saved" ? t("rx.autosaved") : ""}</p>
      {message ? <Alert tone="danger">{message}</Alert> : null}
      <div className="grid gap-3 md:grid-cols-2">
        <Field id="rx-complaints" label={t("rx.complaints")} error={err("complaints")}><Textarea id="rx-complaints" value={state.complaints} maxLength={2000} onChange={(e) => update({ complaints: e.target.value })} /></Field>
        <Field id="rx-findings" label={t("rx.findings")} error={err("findings")}><Textarea id="rx-findings" value={state.findings} maxLength={2000} onChange={(e) => update({ findings: e.target.value })} /></Field>
        <Field id="rx-diagnosis" label={t("rx.diagnosis")} error={err("diagnosis")}><Input id="rx-diagnosis" value={state.diagnosis} maxLength={1000} onChange={(e) => update({ diagnosis: e.target.value })} /></Field>
        <Field id="rx-followup" label={t("rx.followUp")} error={err("followUpDate")}><Input id="rx-followup" type="date" value={state.followUpDate} onChange={(e) => update({ followUpDate: e.target.value })} /></Field>
      </div>

      <fieldset>
        <legend className="mb-1 flex w-full flex-wrap items-center justify-between gap-2 font-semibold">
          <span>{t("rx.medicines")}</span>
          {templates.length ? (
            <Select aria-label={t("rx.applyTemplate")} className="w-auto" value="" onChange={(e) => {
              const tpl = templates.find((x) => x.id === e.target.value);
              if (tpl) update({ items: [...state.items.filter((i) => i.medicineName.trim()), ...tpl.items.map((i) => ({ medicineName: i.medicineName, dose: i.dose, frequency: i.frequency, durationDays: String(i.durationDays), route: i.route ?? "", instructions: i.instructions ?? "" }))] });
            }}>
              <option value="">{t("rx.applyTemplate")}</option>
              {templates.map((tp) => <option key={tp.id} value={tp.id}>{tp.name}</option>)}
            </Select>
          ) : null}
        </legend>
        <div className="space-y-2">
          {state.items.map((it, i) => (
            <div key={i} className="grid gap-2 rounded-md border border-border p-2 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_5rem_2fr_auto]">
              <Input aria-label={t("rx.medicine")} placeholder={t("rx.medicine")} value={it.medicineName} maxLength={120} onChange={(e) => setItem(i, { medicineName: e.target.value })} />
              <Input aria-label={t("rx.dose")} placeholder={t("rx.dose")} value={it.dose} maxLength={60} onChange={(e) => setItem(i, { dose: e.target.value })} />
              <Input aria-label={t("rx.frequency")} placeholder="1-0-1" value={it.frequency} maxLength={60} onChange={(e) => setItem(i, { frequency: e.target.value })} />
              <Input aria-label={t("rx.duration")} placeholder={t("rx.duration")} inputMode="numeric" value={it.durationDays} onChange={(e) => setItem(i, { durationDays: e.target.value })} />
              <Input aria-label={t("rx.instructions")} placeholder={t("rx.instructions")} value={it.instructions} maxLength={200} onChange={(e) => setItem(i, { instructions: e.target.value })} />
              <Button type="button" variant="ghost" onClick={() => update({ items: state.items.filter((_, n) => n !== i) })}>{t("common.delete")}</Button>
              {err(`items.${i}.medicineName`) || err(`items.${i}.durationDays`) ? <p role="alert" className="text-sm text-danger sm:col-span-2 lg:col-span-6">{err(`items.${i}.medicineName`) ?? err(`items.${i}.durationDays`)}</p> : null}
            </div>
          ))}
        </div>
        <Button type="button" size="sm" variant="secondary" className="mt-2" onClick={() => update({ items: [...state.items, { ...emptyItem }] })}>+ {t("rx.addMedicine")}</Button>
      </fieldset>

      <fieldset>
        <legend className="mb-1 font-semibold">{t("rx.labOrders")}</legend>
        {state.labOrders.map((l, i) => (
          <div key={i} className="mb-2 grid gap-2 sm:grid-cols-[2fr_2fr_auto]">
            <Input aria-label={t("rx.test")} placeholder={t("rx.test")} value={l.testName} maxLength={120} onChange={(e) => update({ labOrders: state.labOrders.map((x, n) => (n === i ? { ...x, testName: e.target.value } : x)) })} />
            <Input aria-label={t("common.notes")} placeholder={t("common.notes")} value={l.notes} maxLength={200} onChange={(e) => update({ labOrders: state.labOrders.map((x, n) => (n === i ? { ...x, notes: e.target.value } : x)) })} />
            <Button type="button" variant="ghost" onClick={() => update({ labOrders: state.labOrders.filter((_, n) => n !== i) })}>{t("common.delete")}</Button>
          </div>
        ))}
        <Button type="button" size="sm" variant="secondary" onClick={() => update({ labOrders: [...state.labOrders, { testName: "", notes: "" }] })}>+ {t("rx.addLab")}</Button>
      </fieldset>

      <Field id="rx-advice" label={t("rx.advice")} error={err("advice")}><Textarea id="rx-advice" value={state.advice} maxLength={2000} onChange={(e) => update({ advice: e.target.value })} /></Field>
      <Field id="rx-notes" label={t("rx.clinicalNotes")} error={err("clinicalNotes")}><Textarea id="rx-notes" value={state.clinicalNotes} maxLength={4000} onChange={(e) => update({ clinicalNotes: e.target.value })} /></Field>

      {warnings ? (
        <div className="space-y-2 rounded-md border-2 border-warning p-3">
          {warnings.map((w) => (
            <div key={w.code}>
              <Alert tone="warning">{t(w.message, w.params)}</Alert>
              <Field id={`wr-${w.code}`} label={t("common.reason")} required className="mt-1">
                <Input id={`wr-${w.code}`} value={reasons[w.code] ?? ""} maxLength={500} onChange={(e) => setReasons({ ...reasons, [w.code]: e.target.value })} />
              </Field>
            </div>
          ))}
          <Button disabled={pending || warnings.some((w) => (reasons[w.code] ?? "").trim().length < 3)} onClick={() => sign(warnings.map((w) => ({ code: w.code, reason: reasons[w.code]!.trim() })))}>{t("rx.sign")}</Button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
        {canSign ? <Button size="lg" disabled={pending} onClick={() => sign()}>{pending ? t("common.saving") : t("rx.sign")}</Button> : null}
        <a className="inline-flex min-h-11 items-center px-3 text-accent underline" href={`/api/pdf/prescription/${rx.id}`} target="_blank" rel="noreferrer">{t("rx.pdf")} ({t("rx.draft")})</a>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <Input aria-label={t("rx.templateName")} placeholder={t("rx.templateName")} value={templateName} onChange={(e) => setTemplateName(e.target.value)} className="w-48" maxLength={80} />
          <Button type="button" variant="secondary" size="sm" disabled={!templateName.trim() || pending} onClick={() => start(async () => {
            const items = toPayload(state).items;
            if (!items.length) return;
            const r = await saveTemplateAction({ name: templateName, items } as never);
            if (r.ok) { setTemplateName(""); router.refresh(); } else setMessage(t(r.error.message));
          })}>{t("rx.saveTemplate")}</Button>
        </span>
      </div>
    </div>
  );
}

export function SignedActions({ rxId, canAmend }: { rxId: string; canAmend: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="mt-3 flex flex-wrap gap-2 border-t border-border pt-3">
      <Button asChild><a href={`/api/pdf/prescription/${rxId}`} target="_blank" rel="noreferrer">{t("rx.pdf")} / {t("rx.print")}</a></Button>
      {canAmend ? (
        <Button variant="secondary" disabled={pending} onClick={() => {
          const reason = window.prompt(t("rx.amendReason"));
          if (!reason) return;
          start(async () => { const r = await amendRxAction({ prescriptionId: rxId, reason }); if (!r.ok) setError(t(r.error.message)); router.refresh(); });
        }}>{t("rx.amend")}</Button>
      ) : null}
      {error ? <p role="alert" className="w-full text-sm text-danger">{error}</p> : null}
    </div>
  );
}

export function FinishButton({ encounterId }: { encounterId: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  return <Button disabled={pending} onClick={() => start(async () => { await finishConsultAction({ encounterId }); router.push("/consult"); })}>{t("opd.done")}</Button>;
}

export function CertificateForm({ patientId, encounterId }: { patientId: string; encounterId: string }) {
  const { t } = useI18n();
  const [v, setV] = useState({ kind: "MEDICAL_LEAVE", body: "", fromDate: "", toDate: "" });
  const [result, setResult] = useState<{ id: string; number: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [pending, start] = useTransition();
  return (
    <form className="grid gap-2 md:grid-cols-3" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        const r = await issueCertificateAction({ patientId, encounterId, ...v } as never);
        if (r.ok) { setResult(r.data); setErrors({}); } else setErrors(r.error.fieldErrors ?? { _form: [r.error.message] });
      });
    }}>
      {errors._form ? <Alert tone="danger" className="md:col-span-3">{t(errors._form[0]!)}</Alert> : null}
      {result ? <Alert tone="success" className="md:col-span-3"><a className="underline" href={`/api/pdf/certificate/${result.id}`} target="_blank" rel="noreferrer">{result.number} — {t("rx.pdf")}</a></Alert> : null}
      <Field id="c-kind" label={t("patient.kind")}><Select id="c-kind" value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value })}>{(["MEDICAL_LEAVE", "FITNESS", "OTHER"] as const).map((k) => <option key={k} value={k}>{t(`rx.certKinds.${k}`)}</option>)}</Select></Field>
      <Field id="c-from" label={t("doctor.from")} error={errors.fromDate?.[0] ? t(errors.fromDate[0]) : undefined}><Input id="c-from" type="date" value={v.fromDate} onChange={(e) => setV({ ...v, fromDate: e.target.value })} /></Field>
      <Field id="c-to" label={t("doctor.to")} error={errors.toDate?.[0] ? t(errors.toDate[0]) : undefined}><Input id="c-to" type="date" value={v.toDate} onChange={(e) => setV({ ...v, toDate: e.target.value })} /></Field>
      <Field id="c-body" label={t("rx.certBody")} className="md:col-span-3" error={errors.body?.[0] ? t(errors.body[0]) : undefined}><Textarea id="c-body" value={v.body} maxLength={3000} onChange={(e) => setV({ ...v, body: e.target.value })} /></Field>
      <div className="md:col-span-3"><Button type="submit" disabled={pending}>{t("rx.issueCertificate")}</Button></div>
    </form>
  );
}
