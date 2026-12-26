"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ProviderTemplate } from "@/integrations/whatsapp/provider";
import type { Warning } from "@/shared/errors";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Checkbox, Field, Input, Select } from "@/shared/ui/form-controls";
import { useRun, type RunResult } from "@/shared/ui/use-run";
import { campaignAudienceAction, campaignTestSendAction, cancelCampaignAction, createCampaignAction, panelTemplatesAction, retryBatchAction, startCampaignAction } from "../panel-actions";
import { WarningAck } from "../panel-client";

const MONTHS = [0, 3, 6, 12, 24];

function fill(body: string, values: string[]) {
  return body.replace(/\{\{\s*(\d+)\s*\}\}/g, (_m, n: string) => values[Number(n) - 1] || `{{${n}}}`);
}

export function NewCampaignForm({ branches }: { branches: { id: string; name: string }[] }) {
  const { run, pending, error, t } = useRun();
  const router = useRouter();
  const [templates, setTemplates] = useState<ProviderTemplate[] | null>(null);
  const [name, setName] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [params, setParams] = useState<string[]>([]);
  const [months, setMonths] = useState(0);
  const [branchId, setBranchId] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("10:00");
  const [count, setCount] = useState<number | null>(null);
  const usable = (templates ?? []).filter((x) => !x.hasCards && x.category.toUpperCase() !== "AUTHENTICATION");
  const tpl = usable.find((x) => x.id === templateId);
  if (!templates) {
    return (
      <div className="space-y-2">
        <Button variant="secondary" disabled={pending} onClick={() => run(() => panelTemplatesAction({}) as Promise<RunResult>, (d) => setTemplates(d as ProviderTemplate[]))}>{t("wa.panel.loadTemplates")}</Button>
        {error ? <Alert tone="danger">{error}</Alert> : null}
      </div>
    );
  }
  return (
    <form className="space-y-3" onSubmit={(e) => {
      e.preventDefault();
      run(() => createCampaignAction({ name, templateId, bodyParams: params, lastVisitMonths: months, branchId: branchId || undefined, scheduleDate: date || undefined, scheduleTime: date ? time : "" }) as Promise<RunResult>, (d) => router.push(`/whatsapp/campaigns/${(d as { id: string }).id}`));
    }}>
      <Field id="c-name" label={t("wa.campaigns.name")} hint={t("wa.campaigns.nameHint")}><Input id="c-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} required /></Field>
      <Field id="c-tpl" label={t("wa.campaigns.template")}>
        <Select id="c-tpl" value={templateId} onChange={(e) => { setTemplateId(e.target.value); setParams(Array.from({ length: usable.find((x) => x.id === e.target.value)?.placeholders ?? 0 }, () => "")); }} required>
          <option value="">{t("wa.panel.none")}</option>
          {usable.map((x) => <option key={x.id} value={x.id}>{`${x.name} · ${x.language} · ${x.category}`}</option>)}
        </Select>
      </Field>
      {tpl ? (
        <>
          {params.map((p, i) => (
            <Field key={i} id={`c-p-${i}`} label={`{{${i + 1}}}`}><Input id={`c-p-${i}`} value={p} maxLength={200} onChange={(e) => { const next = [...params]; next[i] = e.target.value; setParams(next); }} required /></Field>
          ))}
          <p className="rounded bg-muted p-2 text-sm">{fill(tpl.body, params)}</p>
          <p className="text-xs text-muted-foreground">{t("wa.campaigns.noClinical")}</p>
        </>
      ) : null}
      <Field id="c-months" label={t("wa.campaigns.audience")}>
        <Select id="c-months" value={String(months)} onChange={(e) => { setMonths(Number(e.target.value)); setCount(null); }}>
          {MONTHS.map((m) => <option key={m} value={m}>{m === 0 ? t("wa.campaigns.allConsented") : t("wa.campaigns.visitedWithin", { months: m })}</option>)}
        </Select>
      </Field>
      {branches.length > 1 ? (
        <Field id="c-branch" label={t("common.branch")}>
          <Select id="c-branch" value={branchId} onChange={(e) => { setBranchId(e.target.value); setCount(null); }}>
            <option value="">{t("wa.campaigns.allBranches")}</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </Select>
        </Field>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={() => run(() => campaignAudienceAction({ lastVisitMonths: months, branchId: branchId || undefined }) as Promise<RunResult>, (d) => setCount((d as { count: number }).count))}>{t("wa.campaigns.count")}</Button>
        {count !== null ? <span className="text-sm">{t("wa.campaigns.countResult", { count })}</span> : null}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field id="c-date" label={t("wa.campaigns.scheduleDate")} hint={t("wa.campaigns.scheduleHint")}><Input id="c-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field id="c-time" label={t("common.time")}><Input id="c-time" type="time" value={time} disabled={!date} onChange={(e) => setTime(e.target.value)} /></Field>
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button type="submit" disabled={pending || !tpl || !name.trim()}>{t("wa.campaigns.saveDraft")}</Button>
    </form>
  );
}

export function CampaignActions({ id, version, status }: { id: string; version: number; status: string }) {
  const { run, pending, error, t } = useRun();
  const [warnings, setWarnings] = useState<Warning[] | null>(null);
  const [phone, setPhone] = useState("");
  const [agree, setAgree] = useState(false);
  const [tested, setTested] = useState(false);
  const start = (acknowledged: { code: string; reason: string }[] = []) => run(() => startCampaignAction({ id, version, acknowledged }) as Promise<RunResult>, () => setWarnings(null), setWarnings);
  return (
    <div className="space-y-3">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {status === "DRAFT" ? (
        <div className="space-y-2 rounded-md border border-border p-3">
          <p className="text-sm font-semibold">{t("wa.campaigns.testTitle")}</p>
          <Field id="c-test" label={t("wa.panel.testPhone")}><Input id="c-test" inputMode="tel" value={phone} maxLength={15} onChange={(e) => setPhone(e.target.value)} /></Field>
          <label className="inline-flex min-h-11 items-center gap-2 text-sm"><Checkbox checked={agree} onChange={(e) => setAgree(e.target.checked)} />{t("wa.panel.realCharge")}</label>
          {tested ? <Alert tone="success">{t("wa.panel.testQueued")}</Alert> : null}
          <Button size="sm" variant="secondary" disabled={pending || !agree || !phone} onClick={() => run(() => campaignTestSendAction({ id, phone }) as Promise<RunResult>, () => setTested(true))}>{t("wa.panel.send")}</Button>
        </div>
      ) : null}
      {warnings ? (
        <WarningAck warnings={warnings} pending={pending} confirmLabel={t("wa.campaigns.startNow")} onCancel={() => setWarnings(null)} onConfirm={(reason) => start(warnings.map((w) => ({ code: w.code, reason })))} />
      ) : (
        <div className="flex flex-wrap gap-2">
          {status === "DRAFT" ? <Button disabled={pending} onClick={() => start()}>{t("wa.campaigns.start")}</Button> : null}
          {["DRAFT", "QUEUED", "SENDING"].includes(status) ? <Button variant="ghost" disabled={pending} onClick={() => { if (window.confirm(t("wa.campaigns.cancelConfirm"))) run(() => cancelCampaignAction({ id }) as Promise<RunResult>); }}>{t("wa.campaigns.cancel")}</Button> : null}
        </div>
      )}
    </div>
  );
}

export function BatchRetry({ id }: { id: string }) {
  const { run, pending, error, t } = useRun();
  const [warnings, setWarnings] = useState<Warning[] | null>(null);
  const go = (acknowledged: { code: string; reason: string }[] = []) => run(() => retryBatchAction({ id, acknowledged }) as Promise<RunResult>, () => setWarnings(null), setWarnings);
  if (warnings) return <WarningAck warnings={warnings} pending={pending} onCancel={() => setWarnings(null)} onConfirm={(reason) => go(warnings.map((w) => ({ code: w.code, reason })))} />;
  return (
    <>
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => go()}>{t("common.retry")}</Button>
      {error ? <p role="alert" className="text-xs text-danger">{error}</p> : null}
    </>
  );
}
