"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import type { Warning } from "@/shared/errors";
import { useI18n } from "@/shared/i18n/client";
import { formatPaise } from "@/shared/money";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Checkbox, Field, Input, Select, Textarea } from "@/shared/ui/form-controls";
import { newIdempotencyKey } from "@/shared/ui/use-action-form";
import { addServiceLineAction, collectPaymentAction, creditNoteAction, discountAction, finalizeAction, refundAction, removeChargeAction } from "../actions";

type Res = { ok: true; data: unknown } | { ok: false; error: { code: string; message: string; params?: Record<string, string | number>; fieldErrors?: Record<string, string[]>; warnings?: Warning[] } };

/** Shared handling: field error beside the field, warnings ask for a reason, then retry. */
function useRun() {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [warnings, setWarnings] = useState<{ list: Warning[]; retry: (acks: { code: string; reason: string }[]) => void } | null>(null);
  const run = (fn: (acks: { code: string; reason: string }[]) => Promise<Res>, onOk?: () => void) => {
    const go = (acks: { code: string; reason: string }[]) =>
      start(async () => {
        setError(null);
        setFieldErrors({});
        const r = await fn(acks);
        if (r.ok) { setWarnings(null); onOk?.(); router.refresh(); return; }
        if (r.error.code === "WARNINGS_REQUIRE_REASON" && r.error.warnings) { setWarnings({ list: r.error.warnings, retry: go }); return; }
        const fe = Object.fromEntries(Object.entries(r.error.fieldErrors ?? {}).map(([k, v]) => [k, t(v[0] ?? "", r.error.params)]));
        setFieldErrors(fe);
        setError(Object.keys(fe).length ? null : t(r.error.message, r.error.params));
      });
    go([]);
  };
  return { run, pending, error, fieldErrors, warnings, setWarnings, t };
}

function WarningBox({ warnings, onConfirm, pending }: { warnings: Warning[]; onConfirm: (acks: { code: string; reason: string }[]) => void; pending: boolean }) {
  const { t } = useI18n();
  const [reason, setReason] = useState("");
  return (
    <div className="space-y-2 rounded-md border-2 border-warning p-3">
      {warnings.map((w) => <Alert key={w.code} tone="warning">{t(w.message, w.params)}</Alert>)}
      <Field id="warn-reason" label={t("common.reason")} required><Textarea id="warn-reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} /></Field>
      <Button disabled={pending || reason.trim().length < 3} onClick={() => onConfirm(warnings.map((w) => ({ code: w.code, reason: reason.trim() })))}>{t("common.confirm")}</Button>
    </div>
  );
}

export function AddItem({ invoiceId, services, hasEncounter }: { invoiceId: string; services: { id: string; name: string; price: number }[]; hasEncounter: boolean }) {
  const { run, pending, error, t } = useRun();
  const [serviceItemId, setService] = useState(services[0]?.id ?? "");
  const [quantity, setQty] = useState("1");
  if (!hasEncounter || services.length === 0) return null;
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); run(() => addServiceLineAction({ invoiceId, serviceItemId, quantity: Number(quantity) } as never) as Promise<Res>); }}>
      <Field id="add-svc" label={t("bill.service")}>
        <Select id="add-svc" value={serviceItemId} onChange={(e) => setService(e.target.value)}>{services.map((s) => <option key={s.id} value={s.id}>{s.name} — {formatPaise(s.price)}</option>)}</Select>
      </Field>
      <Field id="add-qty" label={t("bill.qty")}><Input id="add-qty" inputMode="numeric" className="w-20" value={quantity} onChange={(e) => setQty(e.target.value)} /></Field>
      <Button type="submit" variant="secondary" disabled={pending}>{t("bill.addItem")}</Button>
      {error ? <p role="alert" className="w-full text-sm text-danger">{error}</p> : null}
    </form>
  );
}

export function RemoveLine({ invoiceId, chargeId }: { invoiceId: string; chargeId: string }) {
  const { run, pending, t } = useRun();
  return (
    <Button size="sm" variant="ghost" disabled={pending} onClick={() => {
      const reason = window.prompt(t("common.reason"));
      if (reason) run(() => removeChargeAction({ invoiceId, chargeId, reason }) as Promise<Res>);
    }}>{t("bill.removeLine")}</Button>
  );
}

export function DiscountForm({ invoiceId, version, current, reason: initialReason, buyerGstin: initialGstin }: { invoiceId: string; version: number; current: number; reason: string; buyerGstin: string }) {
  const { run, pending, error, fieldErrors, warnings, t } = useRun();
  const [discount, setDiscount] = useState(current ? (current / 100).toFixed(2) : "");
  const [reason, setReason] = useState(initialReason);
  const [buyerGstin, setGstin] = useState(initialGstin);
  const submit = () => run((acks) => discountAction({ invoiceId, version, discount: discount || "0", reason, buyerGstin, acknowledgedWarnings: acks } as never) as Promise<Res>);
  return (
    <form className="grid gap-2 sm:grid-cols-[8rem_1fr_1fr_auto]" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <Field id="disc" label={`${t("bill.discount")} (₹)`} error={fieldErrors.discount}><Input id="disc" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} /></Field>
      <Field id="disc-reason" label={t("bill.discountReason")} error={fieldErrors.reason}><Input id="disc-reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} /></Field>
      <Field id="gstin" label={t("bill.buyerGstin")} error={fieldErrors.buyerGstin}><Input id="gstin" value={buyerGstin} onChange={(e) => setGstin(e.target.value)} /></Field>
      <div className="flex items-end"><Button type="submit" variant="secondary" disabled={pending}>{t("bill.applyDiscount")}</Button></div>
      {error ? <Alert tone="danger" className="sm:col-span-4">{error}</Alert> : null}
      {warnings ? <div className="sm:col-span-4"><WarningBox warnings={warnings.list} pending={pending} onConfirm={warnings.retry} /></div> : null}
    </form>
  );
}

export function FinalizeButton({ invoiceId, version, disabled }: { invoiceId: string; version: number; disabled: boolean }) {
  const { run, pending, error, warnings, t } = useRun();
  return (
    <div className="space-y-2">
      <Button size="lg" disabled={pending || disabled} onClick={() => run((acks) => finalizeAction({ invoiceId, version, acknowledgedWarnings: acks }) as Promise<Res>)}>{t("bill.finalize")}</Button>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {warnings ? <WarningBox warnings={warnings.list} pending={pending} onConfirm={warnings.retry} /> : null}
    </div>
  );
}

export function PaymentForm({ patientId, invoiceId, due, advance, counters }: { patientId: string; invoiceId: string; due: number; advance: number; counters: string[] }) {
  const { run, pending, error, fieldErrors, t } = useRun();
  const [amount, setAmount] = useState((due / 100).toFixed(2));
  const [mode, setMode] = useState<"CASH" | "UPI" | "CARD" | "BANK" | "ADVANCE">("CASH");
  const [reference, setReference] = useState("");
  const [asAdvance, setAsAdvance] = useState(false);
  const [counter, setCounter] = useState(counters[0] ?? "MAIN");
  const key = useRef(newIdempotencyKey());
  return (
    <form className="grid gap-2" onSubmit={(e) => {
      e.preventDefault();
      run(() => collectPaymentAction({ patientId, invoiceId, amount, mode, reference, asAdvance, counter, idempotencyKey: key.current } as never) as Promise<Res>, () => { key.current = newIdempotencyKey(); });
    }}>
      <Field id="pay-amt" label={`${t("common.amount")} (₹)`} error={fieldErrors.amount}><Input id="pay-amt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
      <Field id="pay-mode" label={t("bill.mode")}>
        <Select id="pay-mode" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
          {(["CASH", "UPI", "CARD", "BANK"] as const).map((m) => <option key={m} value={m}>{t(`bill.modes.${m}`)}</option>)}
          {advance > 0 ? <option value="ADVANCE">{t("bill.modes.ADVANCE")} ({formatPaise(advance)})</option> : null}
        </Select>
      </Field>
      {mode === "UPI" || mode === "CARD" || mode === "BANK" ? <Field id="pay-ref" label={t("bill.reference")} error={fieldErrors.reference} required={mode !== "BANK"}><Input id="pay-ref" value={reference} maxLength={60} onChange={(e) => setReference(e.target.value)} /></Field> : null}
      {counters.length > 1 ? <Field id="pay-counter" label={t("bill.counter")}><Select id="pay-counter" value={counter} onChange={(e) => setCounter(e.target.value)}>{counters.map((c) => <option key={c}>{c}</option>)}</Select></Field> : null}
      {mode !== "ADVANCE" ? <label className="inline-flex min-h-11 items-center gap-2"><Checkbox checked={asAdvance} onChange={(e) => setAsAdvance(e.target.checked)} />{t("bill.asAdvance")}</label> : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button type="submit" size="lg" disabled={pending}>{pending ? t("common.saving") : t("bill.collect")}</Button>
    </form>
  );
}

export function RefundForm({ patientId, invoiceId, counters }: { patientId: string; invoiceId: string; counters: string[] }) {
  const { run, pending, error, fieldErrors, t } = useRun();
  const [v, setV] = useState({ amount: "", mode: "CASH", reference: "", reason: "" });
  const key = useRef(newIdempotencyKey());
  return (
    <form className="grid gap-2" onSubmit={(e) => {
      e.preventDefault();
      run(() => refundAction({ patientId, invoiceId, ...v, counter: counters[0] ?? "MAIN", idempotencyKey: key.current } as never) as Promise<Res>, () => { key.current = newIdempotencyKey(); setV({ amount: "", mode: "CASH", reference: "", reason: "" }); });
    }}>
      <Field id="rf-amt" label={`${t("common.amount")} (₹)`} error={fieldErrors.amount}><Input id="rf-amt" inputMode="decimal" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} /></Field>
      <Field id="rf-mode" label={t("bill.mode")}><Select id="rf-mode" value={v.mode} onChange={(e) => setV({ ...v, mode: e.target.value })}>{(["CASH", "UPI", "CARD", "BANK"] as const).map((m) => <option key={m} value={m}>{t(`bill.modes.${m}`)}</option>)}</Select></Field>
      {v.mode !== "CASH" ? <Field id="rf-ref" label={t("bill.reference")} error={fieldErrors.reference}><Input id="rf-ref" value={v.reference} onChange={(e) => setV({ ...v, reference: e.target.value })} /></Field> : null}
      <Field id="rf-reason" label={t("common.reason")} error={fieldErrors.reason} required><Input id="rf-reason" value={v.reason} maxLength={500} onChange={(e) => setV({ ...v, reason: e.target.value })} /></Field>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button type="submit" variant="secondary" disabled={pending}>{t("bill.refund")}</Button>
    </form>
  );
}

export function CreditNoteForm({ invoiceId }: { invoiceId: string }) {
  const { run, pending, error, fieldErrors, t } = useRun();
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  return (
    <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); run(() => creditNoteAction({ invoiceId, amount, reason } as never) as Promise<Res>, () => { setAmount(""); setReason(""); }); }}>
      <Field id="cn-amt" label={`${t("common.amount")} (₹)`} error={fieldErrors.amount}><Input id="cn-amt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
      <Field id="cn-reason" label={t("common.reason")} error={fieldErrors.reason} required><Input id="cn-reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} /></Field>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button type="submit" variant="secondary" disabled={pending}>{t("bill.creditNote")}</Button>
    </form>
  );
}
