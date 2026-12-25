"use client";
import { useState, useTransition } from "react";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert, Section } from "@/shared/ui/display";
import { Field, Textarea } from "@/shared/ui/form-controls";
import { requestSupportAction } from "../../actions";

export function SupportRequest({ clientId }: { clientId: string }) {
  const { t } = useI18n();
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <Section title={t("privacy.requestTitle")} className="mt-4">
      <form className="grid max-w-xl gap-2" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await requestSupportAction({ clientId, reason }); setMsg(r.ok ? { tone: "success", text: t("privacy.requested") } : { tone: "danger", text: t(r.error.fieldErrors?.reason?.[0] ?? r.error.message) }); if (r.ok) setReason(""); }); }}>
        {msg ? <Alert tone={msg.tone}>{msg.text}</Alert> : null}
        <Field id="sr-reason" label={t("common.reason")} required><Textarea id="sr-reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} /></Field>
        <Button type="submit" variant="secondary" disabled={pending}>{t("admin.requestSupport")}</Button>
      </form>
    </Section>
  );
}
