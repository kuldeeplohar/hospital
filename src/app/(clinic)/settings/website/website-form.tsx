"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Checkbox, Field, Input, Textarea } from "@/shared/ui/form-controls";
import { saveWebsiteAction } from "../actions";

export function WebsiteForm({ version, initial }: { version: number; initial: { onlineBooking: boolean; headline: string; about: string; services: string } }) {
  const { t } = useI18n();
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form className="grid max-w-2xl gap-3" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        const r = await saveWebsiteAction({ version, value: { onlineBooking: v.onlineBooking, headline: v.headline, about: v.about, services: v.services.split("\n").map((s) => s.trim()).filter(Boolean) } });
        setMsg(r.ok ? { tone: "success", text: t("settings.saved") } : { tone: "danger", text: t(r.error.message) });
        router.refresh();
      });
    }}>
      {msg ? <Alert tone={msg.tone}>{msg.text}</Alert> : null}
      <label className="inline-flex min-h-11 items-center gap-2"><Checkbox checked={v.onlineBooking} onChange={(e) => setV({ ...v, onlineBooking: e.target.checked })} />{t("site.onlineBooking")}</label>
      <Field id="w-head" label={t("site.headline")}><Input id="w-head" value={v.headline} maxLength={120} onChange={(e) => setV({ ...v, headline: e.target.value })} /></Field>
      <Field id="w-about" label={t("site.about")}><Textarea id="w-about" value={v.about} maxLength={2000} onChange={(e) => setV({ ...v, about: e.target.value })} /></Field>
      <Field id="w-svc" label={t("site.servicesList")}><Textarea id="w-svc" value={v.services} onChange={(e) => setV({ ...v, services: e.target.value })} /></Field>
      <Button type="submit" disabled={pending}>{t("common.save")}</Button>
    </form>
  );
}
