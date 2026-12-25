"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Field, Input } from "@/shared/ui/form-controls";
import { requestCodeAction, verifyCodeAction } from "../actions";

export function LoginForm() {
  const { t } = useI18n();
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const send = () => start(async () => {
    setError(null);
    const r = await requestCodeAction({ phone });
    if (r.ok) setSent(true);
    else setError(t(Object.values(r.error.fieldErrors ?? {})[0]?.[0] ?? r.error.message));
  });
  const verify = () => start(async () => {
    setError(null);
    const r = await verifyCodeAction({ phone, code });
    if (r.ok) router.replace("/app");
    else setError(t(Object.values(r.error.fieldErrors ?? {})[0]?.[0] ?? r.error.message));
  });
  return (
    <div className="space-y-3">
      <Field id="app-phone" label={t("patient.phone")} required>
        <Input id="app-phone" inputMode="tel" autoComplete="tel" value={phone} disabled={sent} onChange={(e) => setPhone(e.target.value)} />
      </Field>
      {sent ? (
        <>
          <Alert tone="info">{t("app.codeSent")}</Alert>
          <Field id="app-code" label={t("app.code")} required>
            <Input id="app-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
          </Field>
          <div className="flex gap-2">
            <Button size="lg" disabled={pending || code.length !== 6} onClick={verify}>{t("app.signIn")}</Button>
            <Button variant="ghost" disabled={pending} onClick={() => { setSent(false); setCode(""); }}>{t("common.change")}</Button>
          </div>
        </>
      ) : (
        <Button size="lg" disabled={pending || phone.trim().length < 10} onClick={send}>{t("app.sendCode")}</Button>
      )}
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </div>
  );
}
