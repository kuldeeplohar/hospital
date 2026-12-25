"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Field, Input, Select } from "@/shared/ui/form-controls";
import { attendanceAction, calculateCommissionAction, commissionRuleAction, paySalaryAction, prepareSalaryAction, setSalaryAction } from "./actions";

function useAct() {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const run = (fn: () => Promise<{ ok: boolean; error?: { message: string; params?: Record<string, string | number>; code?: string } }>, ok?: string) => start(async () => {
    const r = await fn();
    setMsg(r.ok ? (ok ? { tone: "success", text: ok } : null) : { tone: "danger", text: t(r.error!.message, r.error!.params) });
    router.refresh();
  });
  return { run, pending, msg, t };
}

export function AttendanceButtons({ staffId }: { staffId: string }) {
  const { run, pending, msg, t } = useAct();
  const mark = (kind: "IN" | "OUT") => run(async () => {
    const r = await attendanceAction({ staffId, kind, acknowledgedWarnings: [] });
    if (!r.ok && r.error.code === "WARNINGS_REQUIRE_REASON") {
      const reason = window.prompt(t(r.error.warnings?.[0]?.message ?? "common.reason"));
      if (reason) return attendanceAction({ staffId, kind, acknowledgedWarnings: (r.error.warnings ?? []).map((w) => ({ code: w.code, reason })) });
    }
    return r;
  });
  return (
    <span className="flex flex-wrap gap-1">
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => mark("IN")}>{t("hr.in")}</Button>
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => mark("OUT")}>{t("hr.out")}</Button>
      {msg ? <span role="alert" className="text-sm text-danger">{msg.text}</span> : null}
    </span>
  );
}

export function SalaryTools({ month, staff }: { month: string; staff: { id: string; name: string }[] }) {
  const { run, pending, msg, t } = useAct();
  const [v, setV] = useState({ staffId: staff[0]?.id ?? "", monthly: "" });
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <Field id="sal-staff" label={t("common.name")}><Select id="sal-staff" value={v.staffId} onChange={(e) => setV({ ...v, staffId: e.target.value })}>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
        <Field id="sal-amt" label={t("hr.monthly")}><Input id="sal-amt" inputMode="decimal" value={v.monthly} onChange={(e) => setV({ ...v, monthly: e.target.value })} className="w-32" /></Field>
        <Button variant="secondary" disabled={pending} onClick={() => run(() => setSalaryAction(v as never), t("settings.saved"))}>{t("common.save")}</Button>
        <Button disabled={pending} onClick={() => run(() => prepareSalaryAction({ month }), t("settings.saved"))}>{t("hr.prepare")}</Button>
      </div>
      {msg ? <Alert tone={msg.tone}>{msg.text}</Alert> : null}
    </div>
  );
}

export function PaySalary({ runId }: { runId: string }) {
  const { run, pending, t } = useAct();
  return <Button size="sm" disabled={pending} onClick={() => { const ref = window.prompt(t("bill.reference")); run(() => paySalaryAction({ runId, mode: "BANK", reference: ref ?? "" })); }}>{t("hr.pay")}</Button>;
}

export function CommissionTools({ month, doctors, rules }: { month: string; doctors: { id: string; name: string }[]; rules: { id: string; doctorName: string; category: string; percentBp: number }[] }) {
  const { run, pending, msg, t } = useAct();
  const [v, setV] = useState({ doctorId: doctors[0]?.id ?? "", category: "CONSULTATION", percent: "" });
  return (
    <div className="space-y-2">
      <ul className="text-sm">{rules.map((r) => <li key={r.id}>{r.doctorName}: {r.category} {r.percentBp / 100}%</li>)}</ul>
      <div className="flex flex-wrap items-end gap-2">
        <Field id="cr-doc" label={t("appt.doctor")}><Select id="cr-doc" value={v.doctorId} onChange={(e) => setV({ ...v, doctorId: e.target.value })}>{doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>
        <Field id="cr-cat" label={t("patient.kind")}><Select id="cr-cat" value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })}>{["ALL", "CONSULTATION", "PROCEDURE", "LAB", "RADIOLOGY", "OT"].map((c) => <option key={c}>{c}</option>)}</Select></Field>
        <Field id="cr-pc" label="%"><Input id="cr-pc" inputMode="decimal" value={v.percent} onChange={(e) => setV({ ...v, percent: e.target.value })} className="w-20" /></Field>
        <Button variant="secondary" disabled={pending} onClick={() => run(() => commissionRuleAction(v as never))}>{t("common.save")}</Button>
        <Button disabled={pending} onClick={() => run(() => calculateCommissionAction({ month }), t("settings.saved"))}>{t("hr.calculate")}</Button>
      </div>
      {msg ? <Alert tone={msg.tone}>{msg.text}</Alert> : null}
    </div>
  );
}
