"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Field, Input } from "@/shared/ui/form-controls";
import { createDisplayAction, revokeDisplayAction } from "../actions";

export function DisplayManager({ displays }: { displays: { token: string; label: string }[] }) {
  const { t } = useI18n();
  const router = useRouter();
  const [label, setLabel] = useState("");
  const [pending, start] = useTransition();
  return (
    <div className="space-y-4">
      <ul className="divide-y divide-border">
        {displays.map((d) => (
          <li key={d.token} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className="font-medium">{d.label}</span>
            <span className="flex gap-2">
              <Button asChild size="sm" variant="secondary"><a href={`/display/${d.token}`} target="_blank" rel="noreferrer">{t("display.openLink")}</a></Button>
              <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => { await revokeDisplayAction({ token: d.token }); router.refresh(); })}>{t("display.revoke")}</Button>
            </span>
          </li>
        ))}
      </ul>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await createDisplayAction({ label }); if (r.ok) { setLabel(""); router.refresh(); } }); }}>
        <Field id="dlabel" label={t("settings.displayLabel")} required><Input id="dlabel" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} /></Field>
        <Button type="submit" disabled={pending || label.trim().length < 1}>{t("settings.newDisplay")}</Button>
      </form>
    </div>
  );
}
