"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { WhatsAppSettings } from "@/modules/whatsapp/domain/types";
import { TEMPLATES } from "@/integrations/whatsapp/templates";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Checkbox, Field, Input, Select } from "@/shared/ui/form-controls";
import type { Warning } from "@/shared/errors";
import { useRun, type RunResult } from "@/shared/ui/use-run";
import { WarningAck } from "./panel-client";
import { endTakeoverAction, relayNowAction, retryOutboxAction, rotateWebhookAction, saveWhatsAppSettingsAction, staffReplyAction } from "./actions";

export function RelayNow() {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  return <Button variant="secondary" disabled={pending} onClick={() => start(async () => { await relayNowAction({}); router.refresh(); })}>{t("wa.sendNow")}</Button>;
}

export function OutboxRetry({ id }: { id: string }) {
  const { run, pending, error, t } = useRun();
  const [warnings, setWarnings] = useState<Warning[] | null>(null);
  const go = (acknowledged: { code: string; reason: string }[] = []) => run(() => retryOutboxAction({ id, acknowledged }) as Promise<RunResult>, () => setWarnings(null), setWarnings);
  if (warnings) return <WarningAck warnings={warnings} pending={pending} onCancel={() => setWarnings(null)} onConfirm={(reason) => go(warnings.map((w) => ({ code: w.code, reason })))} />;
  return (
    <>
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => go()}>{t("common.retry")}</Button>
      {error ? <p role="alert" className="text-xs text-danger">{error}</p> : null}
    </>
  );
}

export function RotateWebhook() {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  return <Button size="sm" variant="secondary" className="mt-2" disabled={pending} onClick={() => { if (window.confirm(t("wa.rotateConfirm"))) start(async () => { await rotateWebhookAction({}); router.refresh(); }); }}>{t("wa.rotate")}</Button>;
}

export function InboxItem({ phone, lastAt, canReply }: { phone: string; lastAt: string; canReply: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <li className="space-y-2 py-2">
      <p className="text-sm"><span className="tabular-nums">{phone.slice(0, 5)}xxxxx{phone.slice(-3)}</span> · {lastAt}</p>
      {canReply ? (
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); start(async () => { setError(null); const r = await staffReplyAction({ phone, text }); if (!r.ok) setError(t(r.error.fieldErrors?.text?.[0] ?? r.error.message)); else setText(""); router.refresh(); }); }}>
          <Input aria-label={t("wa.reply")} value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} className="min-w-48 flex-1" />
          <Button type="submit" size="sm" disabled={pending || !text.trim()}>{t("wa.reply")}</Button>
          <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => { await endTakeoverAction({ phone }); router.refresh(); })}>{t("wa.endTakeover")}</Button>
        </form>
      ) : null}
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
    </li>
  );
}

export function WhatsAppSettingsForm({ settings, version }: { settings: WhatsAppSettings; version: number }) {
  const { t } = useI18n();
  const router = useRouter();
  const [v, setV] = useState({ ...settings, ipText: settings.ipAllowlist.join(", ") });
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form className="space-y-3" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        const r = await saveWhatsAppSettingsAction({
          version, provider: v.provider, approvedTemplates: v.approvedTemplates, bookingEnabled: v.bookingEnabled, mockDown: v.mockDown,
          ipAllowlist: v.ipText.split(",").map((x) => x.trim()).filter(Boolean),
        });
        setMsg(r.ok ? { tone: "success", text: t("settings.saved") } : { tone: "danger", text: t(r.error.message) });
        router.refresh();
      });
    }}>
      {msg ? <Alert tone={msg.tone}>{msg.text}</Alert> : null}
      <Field id="wa-provider" label={t("wa.provider")} hint={t("wa.panelNote")}>
        <Select id="wa-provider" value={v.provider} onChange={(e) => setV({ ...v, provider: e.target.value as WhatsAppSettings["provider"] })}>
          {(["mock", "panel", "off"] as const).map((p) => <option key={p} value={p}>{t(`wa.providers.${p}`)}</option>)}
        </Select>
      </Field>
      {v.provider === "panel" ? <p className="text-sm text-muted-foreground">{t("wa.panel.approvedByMapping")}</p> : (
      <fieldset>
        <legend className="mb-1 text-sm font-semibold">{t("wa.approvedTemplates")}</legend>
        <div className="flex flex-wrap gap-x-4">
          {Object.keys(TEMPLATES).map((k) => (
            <label key={k} className="inline-flex min-h-11 items-center gap-2 font-mono text-sm">
              <Checkbox checked={v.approvedTemplates.includes(k)} onChange={(e) => setV({ ...v, approvedTemplates: e.target.checked ? [...v.approvedTemplates, k] : v.approvedTemplates.filter((x) => x !== k) })} />{k}
            </label>
          ))}
        </div>
      </fieldset>
      )}
      <label className="inline-flex min-h-11 items-center gap-2"><Checkbox checked={v.bookingEnabled} onChange={(e) => setV({ ...v, bookingEnabled: e.target.checked })} />{t("wa.bookingEnabled")}</label>
      {v.provider === "mock" ? <label className="ml-4 inline-flex min-h-11 items-center gap-2"><Checkbox checked={v.mockDown} onChange={(e) => setV({ ...v, mockDown: e.target.checked })} />{t("wa.mockDown")}</label> : null}
      <Field id="wa-ips" label={t("wa.ipAllowlist")}><Input id="wa-ips" value={v.ipText} onChange={(e) => setV({ ...v, ipText: e.target.value })} /></Field>
      <Button type="submit" disabled={pending}>{t("common.save")}</Button>
    </form>
  );
}
