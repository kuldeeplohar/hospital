"use client";
import { useState } from "react";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Checkbox, Field, Input, Select } from "@/shared/ui/form-controls";
import { useRun, type RunResult } from "@/shared/ui/use-run";
import { createBranchAction, staffBranchesAction, switchBranchAction } from "./actions";

const asRun = (p: Promise<unknown>) => p as Promise<RunResult>;

export function BranchSwitcher({ branches, current }: { branches: { id: string; name: string }[]; current: string }) {
  const { run, pending, t } = useRun();
  return (
    <Select aria-label={t("branch.current")} value={current} disabled={pending} onChange={(e) => run(() => asRun(switchBranchAction({ branchId: e.target.value })))} className="max-w-44">
      {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
    </Select>
  );
}

export function BranchForm() {
  const { run, pending, error, t } = useRun();
  const empty = { code: "", name: "", address: "", phone: "", gstin: "", stateCode: "" };
  const [v, setV] = useState(empty);
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-3">
        <Field id="br-code" label={t("branch.code")} required><Input id="br-code" value={v.code} onChange={(e) => setV({ ...v, code: e.target.value })} /></Field>
        <Field id="br-name" label={t("branch.name")} required><Input id="br-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
        <Field id="br-phone" label={t("patient.phone")}><Input id="br-phone" inputMode="tel" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} /></Field>
        <Field id="br-addr" label={t("branch.address")}><Input id="br-addr" value={v.address} onChange={(e) => setV({ ...v, address: e.target.value })} /></Field>
        <Field id="br-gst" label="GSTIN"><Input id="br-gst" value={v.gstin} onChange={(e) => setV({ ...v, gstin: e.target.value })} /></Field>
        <Field id="br-state" label={t("branch.stateCode")}><Input id="br-state" inputMode="numeric" value={v.stateCode} onChange={(e) => setV({ ...v, stateCode: e.target.value })} /></Field>
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button variant="secondary" disabled={pending} onClick={() => run(() => asRun(createBranchAction(v as never)), () => setV(empty))}>{t("branch.add")}</Button>
    </div>
  );
}

export function StaffBranches({ staffId, homeBranchId, branches, selected }: { staffId: string; homeBranchId: string; branches: { id: string; name: string }[]; selected: string[] }) {
  const { run, pending, error, t } = useRun();
  const [ids, setIds] = useState<string[]>(selected);
  return (
    <span className="flex flex-wrap items-center gap-3">
      {branches.map((b) => (
        <label key={b.id} className="flex items-center gap-1 text-sm">
          <Checkbox checked={b.id === homeBranchId || ids.includes(b.id)} disabled={b.id === homeBranchId} onChange={(e) => setIds(e.target.checked ? [...ids, b.id] : ids.filter((x) => x !== b.id))} />
          {b.name}{b.id === homeBranchId ? ` (${t("branch.home")})` : ""}
        </label>
      ))}
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => asRun(staffBranchesAction({ staffId, branchIds: ids })))}>{t("common.save")}</Button>
      {error ? <span role="alert" className="text-sm text-danger">{error}</span> : null}
    </span>
  );
}
