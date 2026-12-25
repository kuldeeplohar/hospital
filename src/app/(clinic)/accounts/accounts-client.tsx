"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Field, Input, Select } from "@/shared/ui/form-controls";
import { newIdempotencyKey } from "@/shared/ui/use-action-form";
import { expenseAction, vendorPayAction } from "./actions";

const today = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

export function ExpenseForm() {
  const { t } = useI18n();
  const router = useRouter();
  const [v, setV] = useState(() => ({ date: today(), category: "", amount: "", mode: "CASH", reference: "", note: "" }));
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [pending, start] = useTransition();
  const err = (k: string) => (errors[k]?.[0] ? t(errors[k]![0]!) : undefined);
  return (
    <form className="grid gap-2 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await expenseAction(v as never); if (r.ok) { setV({ ...v, category: "", amount: "", reference: "", note: "" }); setErrors({}); router.refresh(); } else setErrors(r.error.fieldErrors ?? { category: [r.error.message] }); }); }}>
      <Field id="ex-date" label={t("common.date")} error={err("date")}><Input id="ex-date" type="date" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} /></Field>
      <Field id="ex-cat" label={t("acc.category")} error={err("category")} required><Input id="ex-cat" value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })} /></Field>
      <Field id="ex-amt" label={`${t("common.amount")} (₹)`} error={err("amount")} required><Input id="ex-amt" inputMode="decimal" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} /></Field>
      <Field id="ex-mode" label={t("bill.mode")}><Select id="ex-mode" value={v.mode} onChange={(e) => setV({ ...v, mode: e.target.value })}>{["CASH", "UPI", "CARD", "BANK"].map((m) => <option key={m} value={m}>{t(`bill.modes.${m}`)}</option>)}</Select></Field>
      <Field id="ex-ref" label={t("bill.reference")} error={err("reference")}><Input id="ex-ref" value={v.reference} onChange={(e) => setV({ ...v, reference: e.target.value })} /></Field>
      <Field id="ex-note" label={t("common.notes")}><Input id="ex-note" value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} /></Field>
      <div className="sm:col-span-3"><Button type="submit" disabled={pending}>{t("common.add")}</Button></div>
    </form>
  );
}

export function VendorPayForm({ suppliers }: { suppliers: { id: string; name: string }[] }) {
  const { t } = useI18n();
  const router = useRouter();
  const [v, setV] = useState(() => ({ supplierId: suppliers[0]?.id ?? "", date: today(), amount: "", mode: "BANK", reference: "", note: "" }));
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [pending, start] = useTransition();
  const key = useRef(newIdempotencyKey());
  return (
    <form className="grid gap-2 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await vendorPayAction({ ...v, idempotencyKey: key.current } as never); if (r.ok) { key.current = newIdempotencyKey(); setV({ ...v, amount: "", reference: "" }); setMsg({ tone: "success", text: t("settings.saved") }); router.refresh(); } else setMsg({ tone: "danger", text: t(Object.values(r.error.fieldErrors ?? {})[0]?.[0] ?? r.error.message) }); }); }}>
      <Field id="vp-sup" label={t("ph.supplier")}><Select id="vp-sup" value={v.supplierId} onChange={(e) => setV({ ...v, supplierId: e.target.value })}>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
      <Field id="vp-amt" label={`${t("common.amount")} (₹)`} required><Input id="vp-amt" inputMode="decimal" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} /></Field>
      <Field id="vp-mode" label={t("bill.mode")}><Select id="vp-mode" value={v.mode} onChange={(e) => setV({ ...v, mode: e.target.value })}>{["CASH", "UPI", "CARD", "BANK"].map((m) => <option key={m} value={m}>{t(`bill.modes.${m}`)}</option>)}</Select></Field>
      <Field id="vp-ref" label={t("bill.reference")}><Input id="vp-ref" value={v.reference} onChange={(e) => setV({ ...v, reference: e.target.value })} /></Field>
      <div className="flex items-end"><Button type="submit" disabled={pending}>{t("acc.pay")}</Button></div>
      {msg ? <Alert tone={msg.tone} className="sm:col-span-3">{msg.text}</Alert> : null}
    </form>
  );
}
