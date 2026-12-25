"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import type { ActionResult } from "@/shared/action-result";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Badge } from "@/shared/ui/display";

type Kind = "ESSENTIAL_MESSAGES" | "MARKETING" | "DATA_PROCESSING";
const LABEL: Record<Kind, string> = { ESSENTIAL_MESSAGES: "consent.essential", MARKETING: "consent.marketing", DATA_PROCESSING: "consent.dataProcessing" };

/** Records patient consent with the text version shown. */
export function ConsentPanel({ patientId, latest, canEdit, record }: {
  patientId: string;
  latest: { kind: Kind; granted: boolean; textVersion: string }[];
  canEdit: boolean;
  record: (input: { patientId: string; kind: Kind; granted: boolean }) => Promise<ActionResult<{ ok: boolean }>>;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <ul className="space-y-2">
      {(Object.keys(LABEL) as Kind[]).map((k) => {
        const c = latest.find((x) => x.kind === k);
        return (
          <li key={k} className="flex flex-wrap items-center justify-between gap-2">
            <span>{t(LABEL[k])} {c ? <Badge tone={c.granted ? "success" : "neutral"}>{c.granted ? t("common.yes") : t("common.no")} · {t("consent.version", { v: c.textVersion })}</Badge> : <Badge>{t("consent.none")}</Badge>}</span>
            {canEdit ? (
              <span className="flex gap-1">
                <Button size="sm" variant="secondary" disabled={pending} onClick={() => start(async () => { await record({ patientId, kind: k, granted: true }); router.refresh(); })}>{t("consent.grant")}</Button>
                <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => { await record({ patientId, kind: k, granted: false }); router.refresh(); })}>{t("consent.revoke")}</Button>
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
