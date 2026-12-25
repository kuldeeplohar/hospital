"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { Warning } from "@/shared/errors";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Field, Input, Textarea } from "@/shared/ui/form-controls";
import { closeCashAction } from "../actions";

export function CloseCashForm({ date, counter }: { date: string; counter: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [counted, setCounted] = useState("");
  const [warnings, setWarnings] = useState<Warning[] | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const submit = (acks: { code: string; reason: string }[] = []) =>
    start(async () => {
      setError(null);
      const r = await closeCashAction({ counter, businessDate: date, countedCash: counted, acknowledgedWarnings: acks } as never);
      if (r.ok) { router.refresh(); return; }
      if (r.error.code === "WARNINGS_REQUIRE_REASON" && r.error.warnings) { setWarnings(r.error.warnings); return; }
      setError(t(r.error.fieldErrors?.countedCash?.[0] ?? r.error.fieldErrors?.counter?.[0] ?? r.error.message, r.error.params));
    });
  return (
    <form className="grid max-w-md gap-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <Field id="counted" label={`${t("bill.countedCash")} (₹)`} required><Input id="counted" inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value)} /></Field>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {warnings ? (
        <div className="space-y-2">
          {warnings.map((w) => <Alert key={w.code} tone="warning">{t(w.message, w.params)}</Alert>)}
          <Field id="cc-reason" label={t("common.reason")} required><Textarea id="cc-reason" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <Button type="button" disabled={pending || reason.trim().length < 3} onClick={() => submit(warnings.map((w) => ({ code: w.code, reason })))}>{t("bill.close")}</Button>
        </div>
      ) : <Button type="submit" disabled={pending || !counted}>{t("bill.close")}</Button>}
    </form>
  );
}
