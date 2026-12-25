"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { moveTokenAction } from "../appointments/actions";
import { VitalsForm } from "./vitals-form";

type Status = "WAITING" | "CALLED" | "IN_CONSULTATION" | "DONE" | "SKIPPED" | "CANCELLED";

export function QueueActions({ token, canManage, canVitals, canConsult }: { token: { id: string; version: number; status: Status; patientId: string; encounterId: string }; canManage: boolean; canVitals: boolean; canConsult: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [vitals, setVitals] = useState(false);
  const move = (to: Status) =>
    start(async () => {
      setError(null);
      const r = await moveTokenAction({ tokenId: token.id, version: token.version, to });
      if (!r.ok) setError(t(r.error.message, r.error.params));
      router.refresh();
    });
  return (
    <div className="flex flex-wrap items-center gap-1">
      {canManage && token.status === "WAITING" ? <Button size="sm" disabled={pending} onClick={() => move("CALLED")}>{t("opd.call")}</Button> : null}
      {canManage && (token.status === "WAITING" || token.status === "CALLED") ? <Button size="sm" variant="secondary" disabled={pending} onClick={() => move("IN_CONSULTATION")}>{t("opd.start")}</Button> : null}
      {canConsult && token.status === "IN_CONSULTATION" ? <Button size="sm" asChild><Link href={`/consult/${token.encounterId}`}>{t("menu.consult")}</Link></Button> : null}
      {canManage && token.status === "IN_CONSULTATION" ? <Button size="sm" variant="secondary" disabled={pending} onClick={() => move("DONE")}>{t("opd.done")}</Button> : null}
      {canManage && (token.status === "WAITING" || token.status === "CALLED") ? <Button size="sm" variant="ghost" disabled={pending} onClick={() => move("SKIPPED")}>{t("opd.skip")}</Button> : null}
      {canManage && token.status === "SKIPPED" ? <Button size="sm" variant="secondary" disabled={pending} onClick={() => move("WAITING")}>{t("opd.backToQueue")}</Button> : null}
      {canVitals ? <Button size="sm" variant="secondary" onClick={() => setVitals((v) => !v)}>{t("opd.recordVitals")}</Button> : null}
      {error ? <p role="alert" className="w-full text-sm text-danger">{error}</p> : null}
      {vitals ? <div className="mt-2 w-full"><VitalsForm patientId={token.patientId} encounterId={token.encounterId} onDone={() => { setVitals(false); router.refresh(); }} /></div> : null}
    </div>
  );
}
