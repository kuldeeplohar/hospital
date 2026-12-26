"use client";
import { useState } from "react";
import type { PanelTemplateMap } from "@/integrations/whatsapp/panel-mapping";
import type { ProviderTemplate } from "@/integrations/whatsapp/provider";
import { TEMPLATES, type TemplateKey } from "@/integrations/whatsapp/templates";
import type { Warning } from "@/shared/errors";
import { Button } from "@/shared/ui/button";
import { Alert, Badge } from "@/shared/ui/display";
import { Checkbox, Field, Input, Select } from "@/shared/ui/form-controls";
import { useRun, type RunResult } from "@/shared/ui/use-run";
import { clearPanelLoginAction, panelTemplatesAction, panelTestSendAction, savePanelLoginAction, savePanelMappingAction, testPanelAction } from "./panel-actions";

/** Asks for a reason before continuing past a warning (same pattern as billing and booking). */
export function WarningAck({ warnings, pending, onConfirm, onCancel, confirmLabel }: { warnings: Warning[]; pending: boolean; onConfirm: (reason: string) => void; onCancel: () => void; confirmLabel?: string }) {
  const { t } = useRun();
  const [reason, setReason] = useState("");
  return (
    <div className="space-y-2 rounded-md border border-warning p-3">
      {warnings.map((w) => <Alert key={w.code} tone="warning">{t(w.message, w.params)}</Alert>)}
      <Field id="ack-reason" label={t("common.reason")}><Input id="ack-reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} /></Field>
      <div className="flex gap-2">
        <Button type="button" disabled={pending || reason.trim().length < 3} onClick={() => onConfirm(reason)}>{confirmLabel ?? t("common.confirm")}</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>{t("common.cancel")}</Button>
      </div>
    </div>
  );
}

export function PanelLogin({ hint }: { hint: string | null }) {
  const { run, pending, error, t } = useRun();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [ok, setOk] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      {hint ? <p className="text-sm">{t("wa.panel.loggedInAs")}: <span className="font-mono">{hint}</span></p> : <Alert tone="warning">{t("wa.panel.noLogin")}</Alert>}
      {ok ? <Alert tone="success">{ok}</Alert> : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <form className="grid gap-3 sm:grid-cols-2" autoComplete="off" onSubmit={(e) => {
        e.preventDefault();
        setOk(null);
        run(() => savePanelLoginAction({ username, password }) as Promise<RunResult>, (d) => { setPassword(""); setOk(t("wa.panel.loginSaved", { count: (d as { templates: number }).templates })); });
      }}>
        <Field id="panel-user" label={t("wa.panel.username")}><Input id="panel-user" type="email" autoComplete="off" value={username} maxLength={200} onChange={(e) => setUsername(e.target.value)} required /></Field>
        <Field id="panel-pass" label={t("wa.panel.password")} hint={t("wa.panel.passwordHint")}><Input id="panel-pass" type="password" autoComplete="new-password" value={password} maxLength={200} onChange={(e) => setPassword(e.target.value)} required /></Field>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button type="submit" disabled={pending || !username || !password}>{t("wa.panel.saveLogin")}</Button>
          {hint ? <Button type="button" variant="secondary" disabled={pending} onClick={() => run(() => testPanelAction({}) as Promise<RunResult>, (d) => setOk(t("wa.panel.connected", { count: (d as { templates: number }).templates })))}>{t("wa.panel.test")}</Button> : null}
          {hint ? <Button type="button" variant="ghost" disabled={pending} onClick={() => { if (window.confirm(t("wa.panel.removeConfirm"))) run(() => clearPanelLoginAction({}) as Promise<RunResult>); }}>{t("wa.panel.removeLogin")}</Button> : null}
        </div>
      </form>
    </div>
  );
}

function fill(body: string, values: string[]) {
  return body.replace(/\{\{\s*(\d+)\s*\}\}/g, (_m, n: string) => values[Number(n) - 1] || `{{${n}}}`);
}

function MappingRow({ k, language, current, templates, canSend }: { k: TemplateKey; language: "en" | "hi"; current: PanelTemplateMap[string]["en"]; templates: ProviderTemplate[]; canSend: boolean }) {
  const { run, pending, error, t } = useRun();
  const names = TEMPLATES[k].variables as readonly string[];
  const [templateId, setTemplateId] = useState(current?.templateId ?? "");
  const [params, setParams] = useState<string[]>(current?.params ?? []);
  const [saved, setSaved] = useState(false);
  const tpl = templates.find((x) => x.id === templateId);
  const choose = (id: string) => {
    setTemplateId(id);
    const n = templates.find((x) => x.id === id)?.placeholders ?? 0;
    setParams(Array.from({ length: n }, (_v, i) => names[i] ?? names[0] ?? ""));
    setSaved(false);
  };
  const usable = templates.filter((x) => !x.hasCards);
  return (
    <div className="space-y-2 rounded-md border border-border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-sm">{k}</span>
        <Badge tone="info">{language === "en" ? "English" : "हिन्दी"}</Badge>
        {current ? <Badge tone="success">{current.name}</Badge> : <Badge tone="warning">{t("wa.panel.notMapped")}</Badge>}
      </div>
      <Field id={`m-${k}-${language}`} label={t("wa.panel.panelTemplate")}>
        <Select id={`m-${k}-${language}`} value={templateId} onChange={(e) => choose(e.target.value)}>
          <option value="">{t("wa.panel.none")}</option>
          {usable.map((x) => <option key={x.id} value={x.id}>{`${x.name} · ${x.language} · ${x.category} · {${x.placeholders}}`}</option>)}
        </Select>
      </Field>
      {tpl ? (
        <>
          <div className="grid gap-2 sm:grid-cols-3">
            {params.map((p, i) => (
              <Field key={i} id={`m-${k}-${language}-${i}`} label={`{{${i + 1}}}`}>
                <Select id={`m-${k}-${language}-${i}`} value={p} onChange={(e) => { const next = [...params]; next[i] = e.target.value; setParams(next); setSaved(false); }}>
                  {names.map((n) => <option key={n} value={n}>{t(`wa.vars.${n}`)}</option>)}
                </Select>
              </Field>
            ))}
          </div>
          <p className="rounded bg-muted p-2 text-sm">{fill(tpl.body, params.map((p) => `[${t(`wa.vars.${p}`)}]`))}</p>
          {tpl.category.toUpperCase() === "MARKETING" && TEMPLATES[k].essential ? <Alert tone="warning">{t("wa.panel.marketingForEssential")}</Alert> : null}
        </>
      ) : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {saved ? <Alert tone="success">{t("settings.saved")}</Alert> : null}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={pending || !templateId} onClick={() => run(() => savePanelMappingAction({ key: k, language, mapping: { templateId, params } }) as Promise<RunResult>, () => setSaved(true))}>{t("common.save")}</Button>
        {current ? <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => savePanelMappingAction({ key: k, language, mapping: null }) as Promise<RunResult>, () => { setTemplateId(""); setParams([]); })}>{t("wa.panel.unmap")}</Button> : null}
        {current && canSend ? <PanelTestSend k={k} language={language} /> : null}
      </div>
    </div>
  );
}

function PanelTestSend({ k, language }: { k: TemplateKey; language: "en" | "hi" }) {
  const { run, pending, error, t } = useRun();
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState("");
  const [agree, setAgree] = useState(false);
  const [done, setDone] = useState(false);
  if (!open) return <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>{t("wa.panel.testSend")}</Button>;
  return (
    <div className="w-full space-y-2 rounded-md bg-muted p-2">
      <Field id={`ts-${k}-${language}`} label={t("wa.panel.testPhone")}><Input id={`ts-${k}-${language}`} inputMode="tel" value={phone} maxLength={15} onChange={(e) => setPhone(e.target.value)} /></Field>
      <label className="inline-flex min-h-11 items-center gap-2 text-sm"><Checkbox checked={agree} onChange={(e) => setAgree(e.target.checked)} />{t("wa.panel.realCharge")}</label>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {done ? <Alert tone="success">{t("wa.panel.testQueued")}</Alert> : null}
      <div className="flex gap-2">
        <Button size="sm" disabled={pending || !agree || !phone} onClick={() => run(() => panelTestSendAction({ key: k, language, phone }) as Promise<RunResult>, () => setDone(true))}>{t("wa.panel.send")}</Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>{t("common.cancel")}</Button>
      </div>
    </div>
  );
}

/** Loads the panel's approved templates, then one row per message and language. */
export function PanelMapping({ map, canSend }: { map: PanelTemplateMap; canSend: boolean }) {
  const { run, pending, error, t } = useRun();
  const [templates, setTemplates] = useState<ProviderTemplate[] | null>(null);
  const keys = Object.keys(TEMPLATES) as TemplateKey[];
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{t("wa.panel.mappingHelp")}</p>
      <Button variant="secondary" disabled={pending} onClick={() => run(() => panelTemplatesAction({}) as Promise<RunResult>, (d) => setTemplates(d as ProviderTemplate[]))}>{templates ? t("wa.panel.reload") : t("wa.panel.loadTemplates")}</Button>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!templates ? (
        <ul className="grid gap-1 text-sm sm:grid-cols-2">
          {keys.map((k) => (
            <li key={k} className="flex items-center gap-2"><span className="font-mono">{k}</span>{map[k]?.en || map[k]?.hi ? <Badge tone="success">{[map[k]?.en ? "EN" : null, map[k]?.hi ? "HI" : null].filter(Boolean).join(" + ")}</Badge> : <Badge tone="warning">{t("wa.panel.notMapped")}</Badge>}</li>
          ))}
        </ul>
      ) : templates.length === 0 ? <Alert tone="warning">{t("wa.panel.noTemplates")}</Alert> : (
        <div className="grid gap-3 lg:grid-cols-2">
          {keys.flatMap((k) => (["en", "hi"] as const).map((lang) => <MappingRow key={`${k}-${lang}`} k={k} language={lang} current={map[k]?.[lang]} templates={templates} canSend={canSend} />))}
        </div>
      )}
    </div>
  );
}
