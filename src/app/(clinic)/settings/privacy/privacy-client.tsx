"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Field, Input, Select } from "@/shared/ui/form-controls";
import { approveSupportAction, createDataRequestAction, resolveDataRequestAction, revokeSupportAction } from "../actions";

export function SupportGrantActions({ grantId, pending }: { grantId: string; pending: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const [hours, setHours] = useState("4");
  const [busy, start] = useTransition();
  return (
    <span className="flex items-center gap-2">
      {pending ? (
        <>
          <Input aria-label={t("settings.hours")} inputMode="numeric" value={hours} onChange={(e) => setHours(e.target.value)} className="w-16" />
          <Button size="sm" disabled={busy} onClick={() => start(async () => { await approveSupportAction({ grantId, hours: Number(hours) }); router.refresh(); })}>{t("settings.approve")}</Button>
        </>
      ) : null}
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => start(async () => { await revokeSupportAction({ grantId }); router.refresh(); })}>{t("settings.revoke")}</Button>
    </span>
  );
}

export function DataRequestForm() {
  const { t } = useI18n();
  const router = useRouter();
  const [v, setV] = useState({ uhid: "", kind: "EXPORT", details: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  return (
    <form className="grid gap-2 sm:grid-cols-[1fr_1fr_2fr_auto]" onSubmit={(e) => { e.preventDefault(); start(async () => { setError(null); const r = await createDataRequestAction(v as never); if (!r.ok) setError(t(r.error.fieldErrors?.uhid?.[0] ?? r.error.message)); else { setV({ uhid: "", kind: "EXPORT", details: "" }); router.refresh(); } }); }}>
      <Field id="dr-uhid" label={t("patient.uhid")} required><Input id="dr-uhid" value={v.uhid} onChange={(e) => setV({ ...v, uhid: e.target.value })} /></Field>
      <Field id="dr-kind" label={t("patient.kind")}><Select id="dr-kind" value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value })}>{["EXPORT", "CORRECTION", "DELETION"].map((k) => <option key={k} value={k}>{t(`privacy.kinds.${k}`)}</option>)}</Select></Field>
      <Field id="dr-details" label={t("common.notes")}><Input id="dr-details" value={v.details} maxLength={500} onChange={(e) => setV({ ...v, details: e.target.value })} /></Field>
      <div className="flex items-end"><Button type="submit" disabled={busy}>{t("common.add")}</Button></div>
      {error ? <Alert tone="danger" className="sm:col-span-4">{error}</Alert> : null}
    </form>
  );
}

export function ResolveRequest({ requestId, patientId, kind }: { requestId: string; patientId: string; kind: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [resolution, setResolution] = useState(kind === "DELETION" ? t("privacy.deletionDefault") : "");
  const [busy, start] = useTransition();
  return (
    <div className="flex flex-wrap items-end gap-2">
      {kind === "EXPORT" ? <Button asChild size="sm" variant="secondary"><a href={`/api/patient-export/${patientId}`}>{t("common.download")}</a></Button> : null}
      <Input aria-label={t("privacy.resolution")} value={resolution} onChange={(e) => setResolution(e.target.value)} className="min-w-64 flex-1" maxLength={500} />
      <Button size="sm" disabled={busy || resolution.trim().length < 3} onClick={() => start(async () => { await resolveDataRequestAction({ requestId, status: "DONE", resolution }); router.refresh(); })}>{t("common.done")}</Button>
      <Button size="sm" variant="ghost" disabled={busy || resolution.trim().length < 3} onClick={() => start(async () => { await resolveDataRequestAction({ requestId, status: "REJECTED", resolution }); router.refresh(); })}>{t("privacy.reject")}</Button>
    </div>
  );
}
