"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert, Table, Td, Th } from "@/shared/ui/display";
import { Field, Input } from "@/shared/ui/form-controls";
import { saveClinicalRangesAction } from "../actions";

type Ranges = Record<string, { min: number; max: number }>;

export function RangesForm({ version, ranges, approvedBy }: { version: number; ranges: Ranges; approvedBy: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [values, setValues] = useState(Object.fromEntries(Object.entries(ranges).map(([k, v]) => [k, { min: String(v.min), max: String(v.max) }])));
  const [doctor, setDoctor] = useState(approvedBy);
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form className="space-y-3" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        const parsed = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { min: Number(v.min), max: Number(v.max) }]));
        const r = await saveClinicalRangesAction({ version, value: { ranges: parsed as never, approvedByDoctor: doctor.trim() || null, approvedAt: doctor.trim() ? new Date().toISOString() : null } });
        setMsg(r.ok ? { tone: "success", text: t("settings.saved") } : { tone: "danger", text: t(r.error.message) });
        router.refresh();
      });
    }}>
      {msg ? <Alert tone={msg.tone}>{msg.text}</Alert> : null}
      <Table>
        <thead><tr><Th /><Th>Min</Th><Th>Max</Th></tr></thead>
        <tbody>
          {Object.keys(values).map((k) => (
            <tr key={k}>
              <Td>{t(`opd.vitals.${k}`)}</Td>
              <Td><Input aria-label={`${k} min`} inputMode="decimal" value={values[k]!.min} onChange={(e) => setValues({ ...values, [k]: { ...values[k]!, min: e.target.value } })} /></Td>
              <Td><Input aria-label={`${k} max`} inputMode="decimal" value={values[k]!.max} onChange={(e) => setValues({ ...values, [k]: { ...values[k]!, max: e.target.value } })} /></Td>
            </tr>
          ))}
        </tbody>
      </Table>
      <Field id="appr" label={t("settings.approvedBy")} required><Input id="appr" value={doctor} onChange={(e) => setDoctor(e.target.value)} maxLength={100} /></Field>
      <Button type="submit" disabled={pending}>{t("common.save")}</Button>
    </form>
  );
}
