"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { DOCUMENT_KINDS } from "@/modules/insurance/domain/types";
import { PatientPicker } from "@/modules/patients/components/patient-picker";
import type { Warning } from "@/shared/errors";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Checkbox, Field, Input, Select } from "@/shared/ui/form-controls";
import { newIdempotencyKey } from "@/shared/ui/use-action-form";
import { useRun, type RunResult } from "@/shared/ui/use-run";
import { searchPatientsAction } from "../patients/actions";
import {
  cancelClaimAction, claimAction, claimAnswerAction, claimDecisionAction, claimDocumentAction, claimQueryAction, insurerAction, policyAction, preAuthAction,
  preAuthDecisionAction, settleClaimAction, submitClaimAction,
} from "./actions";

const asRun = (p: Promise<unknown>) => p as Promise<RunResult>;
type Opt = { id: string; name: string };

export function InsurerForm() {
  const { run, pending, error, t } = useRun();
  const [v, setV] = useState({ name: "", kind: "INSURER", requiredDocs: ["POLICY_COPY", "ID_PROOF"] as string[] });
  const toggle = (k: string) => setV({ ...v, requiredDocs: v.requiredDocs.includes(k) ? v.requiredDocs.filter((x) => x !== k) : [...v.requiredDocs, k] });
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-2">
        <Field id="in-name" label={t("ins.insurerName")} required><Input id="in-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
        <Field id="in-kind" label={t("patient.kind")}><Select id="in-kind" value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value })}>{["INSURER", "TPA", "GOVT_SCHEME", "CORPORATE"].map((k) => <option key={k} value={k}>{t(`ins.kinds.${k}`)}</option>)}</Select></Field>
      </div>
      <fieldset>
        <legend className="text-sm font-medium">{t("ins.requiredDocs")}</legend>
        <div className="flex flex-wrap gap-3">
          {DOCUMENT_KINDS.filter((k) => k !== "FINAL_BILL" && k !== "DISCHARGE_SUMMARY").map((k) => (
            <label key={k} className="flex items-center gap-1 text-sm"><Checkbox checked={v.requiredDocs.includes(k)} onChange={() => toggle(k)} /> {t(`ins.docs.${k}`)}</label>
          ))}
        </div>
      </fieldset>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button variant="secondary" disabled={pending} onClick={() => run(() => asRun(insurerAction(v as never)), () => setV({ ...v, name: "" }))}>{t("ins.addInsurer")}</Button>
    </div>
  );
}

export function PolicyForm({ insurers }: { insurers: Opt[] }) {
  const { run, pending, error, t } = useRun();
  const [patient, setPatient] = useState<{ id: string; name: string } | null>(null);
  const companies = insurers;
  const [v, setV] = useState({ insurerId: companies[0]?.id ?? "", tpaId: "", policyNumber: "", memberId: "", holderName: "", validFrom: "", validTo: "", sumInsured: "" });
  const [ok, setOk] = useState(false);
  if (!insurers.length) return <p className="text-sm text-muted-foreground">{t("ins.addInsurerFirst")}</p>;
  return (
    <div className="space-y-2">
      {patient ? <p className="flex items-center gap-2"><strong>{patient.name}</strong> <Button size="sm" variant="ghost" onClick={() => setPatient(null)}>{t("common.change")}</Button></p> : <PatientPicker search={(i) => searchPatientsAction(i as never)} onPick={(p) => { setPatient({ id: p.id, name: p.name }); setV((x) => ({ ...x, holderName: x.holderName || p.name })); }} />}
      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
        <Field id="po-ins" label={t("ins.insurer")}><Select id="po-ins" value={v.insurerId} onChange={(e) => setV({ ...v, insurerId: e.target.value })}>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field id="po-tpa" label={t("ins.tpa")}><Select id="po-tpa" value={v.tpaId} onChange={(e) => setV({ ...v, tpaId: e.target.value })}><option value="">—</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field id="po-num" label={t("ins.policyNumber")} required><Input id="po-num" value={v.policyNumber} onChange={(e) => setV({ ...v, policyNumber: e.target.value })} /></Field>
        <Field id="po-mem" label={t("ins.memberId")}><Input id="po-mem" value={v.memberId} onChange={(e) => setV({ ...v, memberId: e.target.value })} /></Field>
        <Field id="po-holder" label={t("ins.holder")} required><Input id="po-holder" value={v.holderName} onChange={(e) => setV({ ...v, holderName: e.target.value })} /></Field>
        <Field id="po-from" label={t("ins.validFrom")} required><Input id="po-from" type="date" value={v.validFrom} onChange={(e) => setV({ ...v, validFrom: e.target.value })} /></Field>
        <Field id="po-to" label={t("ins.validTo")} required><Input id="po-to" type="date" value={v.validTo} onChange={(e) => setV({ ...v, validTo: e.target.value })} /></Field>
        <Field id="po-sum" label={t("ins.sumInsured")}><Input id="po-sum" inputMode="decimal" value={v.sumInsured} onChange={(e) => setV({ ...v, sumInsured: e.target.value })} /></Field>
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {ok ? <Alert tone="success">{t("common.saved")}</Alert> : null}
      <Button disabled={!patient || pending} onClick={() => run(() => asRun(policyAction({ patientId: patient?.id ?? "", ...v, tpaId: v.tpaId || undefined, sumInsured: v.sumInsured || undefined } as never)), () => { setOk(true); setPatient(null); setV({ ...v, policyNumber: "", memberId: "", holderName: "" }); })}>{t("ins.addPolicy")}</Button>
    </div>
  );
}

/** On a final invoice: start a claim against one of the patient's policies. */
export function NewClaimForm({ invoiceId, policies, preAuths, suggested }: { invoiceId: string; policies: Opt[]; preAuths: Opt[]; suggested: string }) {
  const { run, pending, error, t } = useRun();
  const [v, setV] = useState({ policyId: policies[0]?.id ?? "", preAuthId: "", claimed: suggested });
  const [warnings, setWarnings] = useState<Warning[] | null>(null);
  const [reason, setReason] = useState("");
  const [done, setDone] = useState<{ id: string; number: string } | null>(null);
  const key = useRef(newIdempotencyKey());
  if (!policies.length) return <p className="text-sm text-muted-foreground">{t("ins.noPolicy")} <Link className="underline" href="/insurance">{t("ins.addPolicy")} →</Link></p>;
  const go = (acks: { code: string; reason: string }[]) => run(() => asRun(claimAction({ invoiceId, policyId: v.policyId, preAuthId: v.preAuthId || undefined, claimed: v.claimed, acknowledgedWarnings: acks, idempotencyKey: key.current } as never)), (d) => { key.current = newIdempotencyKey(); setWarnings(null); setDone(d as { id: string; number: string }); }, setWarnings);
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-3">
        <Field id="cl-pol" label={t("ins.policy")}><Select id="cl-pol" value={v.policyId} onChange={(e) => setV({ ...v, policyId: e.target.value })}>{policies.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
        <Field id="cl-pa" label={t("ins.preAuth")}><Select id="cl-pa" value={v.preAuthId} onChange={(e) => setV({ ...v, preAuthId: e.target.value })}><option value="">—</option>{preAuths.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
        <Field id="cl-amt" label={t("ins.claimAmount")} required><Input id="cl-amt" inputMode="decimal" value={v.claimed} onChange={(e) => setV({ ...v, claimed: e.target.value })} /></Field>
      </div>
      {warnings ? (
        <div className="space-y-2 rounded-md border-2 border-warning p-3">
          {warnings.map((w) => <Alert key={w.code} tone="warning">{t(w.message, w.params)}</Alert>)}
          <Input aria-label={t("common.reason")} placeholder={t("common.reason")} value={reason} onChange={(e) => setReason(e.target.value)} />
          <Button disabled={pending || reason.trim().length < 3} onClick={() => go(warnings.map((w) => ({ code: w.code, reason })))}>{t("common.confirm")}</Button>
        </div>
      ) : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {done ? <Alert tone="success"><Link className="underline" href={`/insurance/claims/${done.id}`}>{done.number} →</Link></Alert> : null}
      <Button disabled={pending} onClick={() => go([])}>{t("ins.createClaim")}</Button>
    </div>
  );
}

export function PreAuthForm({ encounterId, policies }: { encounterId: string; policies: Opt[] }) {
  const { run, pending, error, t } = useRun();
  const [v, setV] = useState({ policyId: policies[0]?.id ?? "", requested: "", notes: "" });
  if (!policies.length) return <p className="text-sm text-muted-foreground">{t("ins.noPolicy")}</p>;
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-3">
        <Field id="pa-pol" label={t("ins.policy")}><Select id="pa-pol" value={v.policyId} onChange={(e) => setV({ ...v, policyId: e.target.value })}>{policies.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
        <Field id="pa-amt" label={t("ins.requested")} required><Input id="pa-amt" inputMode="decimal" value={v.requested} onChange={(e) => setV({ ...v, requested: e.target.value })} /></Field>
        <Field id="pa-notes" label={t("common.notes")}><Input id="pa-notes" value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></Field>
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button variant="secondary" disabled={pending} onClick={() => run(() => asRun(preAuthAction({ encounterId, ...v } as never)), () => setV({ ...v, requested: "", notes: "" }))}>{t("ins.requestPreAuth")}</Button>
    </div>
  );
}

export function PreAuthDecision({ preAuthId, version }: { preAuthId: string; version: number }) {
  const { run, pending, error, t } = useRun();
  const [v, setV] = useState({ status: "APPROVED", approved: "", insurerRef: "" });
  return (
    <div className="mt-1 flex flex-wrap items-end gap-2">
      <Select aria-label={t("common.status")} value={v.status} onChange={(e) => setV({ ...v, status: e.target.value })} className="w-36">{["APPROVED", "PARTIAL", "QUERY", "REJECTED", "CANCELLED"].map((s) => <option key={s} value={s}>{t(`ins.paStatus.${s}`)}</option>)}</Select>
      {v.status === "APPROVED" || v.status === "PARTIAL" ? <Input aria-label={t("ins.approved")} placeholder={t("ins.approved")} inputMode="decimal" value={v.approved} onChange={(e) => setV({ ...v, approved: e.target.value })} className="w-32" /> : null}
      <Input aria-label={t("ins.insurerRef")} placeholder={t("ins.insurerRef")} value={v.insurerRef} onChange={(e) => setV({ ...v, insurerRef: e.target.value })} className="w-36" />
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => asRun(preAuthDecisionAction({ preAuthId, version, status: v.status, approved: v.approved || undefined, insurerRef: v.insurerRef || undefined } as never)))}>{t("common.save")}</Button>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
    </div>
  );
}

export function AttachDocument({ claimId, documents }: { claimId: string; documents: Opt[] }) {
  const { run, pending, error, t } = useRun();
  const [v, setV] = useState({ documentId: documents[0]?.id ?? "", kind: "POLICY_COPY" });
  if (!documents.length) return <p className="text-sm text-muted-foreground">{t("ins.uploadOnPatient")}</p>;
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Field id="cd-doc" label={t("ins.document")}><Select id="cd-doc" value={v.documentId} onChange={(e) => setV({ ...v, documentId: e.target.value })}>{documents.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>
      <Field id="cd-kind" label={t("patient.kind")}><Select id="cd-kind" value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value })}>{DOCUMENT_KINDS.map((k) => <option key={k} value={k}>{t(`ins.docs.${k}`)}</option>)}</Select></Field>
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => asRun(claimDocumentAction({ claimId, ...v } as never)))}>{t("ins.attach")}</Button>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
    </div>
  );
}

export function SubmitClaimButton({ claimId, version }: { claimId: string; version: number }) {
  const { run, pending, error, t } = useRun();
  return <div className="space-y-1"><Button disabled={pending} onClick={() => run(() => asRun(submitClaimAction({ claimId, version })))}>{t("ins.submit")}</Button>{error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}</div>;
}

export function QueryForm({ claimId, version }: { claimId: string; version: number }) {
  const { run, pending, error, t } = useRun();
  const [question, setQ] = useState("");
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Field id="cq-q" label={t("ins.insurerQuery")}><Input id="cq-q" value={question} onChange={(e) => setQ(e.target.value)} className="w-80" /></Field>
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => asRun(claimQueryAction({ claimId, version, question })), () => setQ(""))}>{t("ins.recordQuery")}</Button>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
    </div>
  );
}

export function AnswerForm({ claimId, queryId }: { claimId: string; queryId: string }) {
  const { run, pending, error, t } = useRun();
  const [response, setR] = useState("");
  return (
    <div className="mt-1 flex flex-wrap items-end gap-2">
      <Input aria-label={t("ins.answer")} placeholder={t("ins.answer")} value={response} onChange={(e) => setR(e.target.value)} className="w-80" />
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => asRun(claimAnswerAction({ claimId, queryId, response })))}>{t("common.save")}</Button>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
    </div>
  );
}

export function DecisionForm({ claimId, version }: { claimId: string; version: number }) {
  const { run, pending, error, t } = useRun();
  const [v, setV] = useState({ status: "APPROVED", approved: "", insurerRef: "", reason: "" });
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-4">
        <Field id="cdc-s" label={t("ins.decision")}><Select id="cdc-s" value={v.status} onChange={(e) => setV({ ...v, status: e.target.value })}><option value="APPROVED">{t("ins.status.APPROVED")}</option><option value="REJECTED">{t("ins.status.REJECTED")}</option></Select></Field>
        {v.status === "APPROVED" ? <Field id="cdc-a" label={t("ins.approved")}><Input id="cdc-a" inputMode="decimal" value={v.approved} onChange={(e) => setV({ ...v, approved: e.target.value })} /></Field> : <Field id="cdc-r" label={t("common.reason")}><Input id="cdc-r" value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} /></Field>}
        <Field id="cdc-ref" label={t("ins.insurerRef")}><Input id="cdc-ref" value={v.insurerRef} onChange={(e) => setV({ ...v, insurerRef: e.target.value })} /></Field>
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button variant="secondary" disabled={pending} onClick={() => run(() => asRun(claimDecisionAction({ claimId, version, status: v.status, approved: v.approved || undefined, insurerRef: v.insurerRef || undefined, reason: v.reason || undefined } as never)))}>{t("common.save")}</Button>
    </div>
  );
}

export function SettleForm({ claimId, version }: { claimId: string; version: number }) {
  const { run, pending, error, t } = useRun();
  const [v, setV] = useState({ settled: "", tds: "0", reference: "" });
  const key = useRef(newIdempotencyKey());
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-3">
        <Field id="st-amt" label={t("ins.settledAmount")} required><Input id="st-amt" inputMode="decimal" value={v.settled} onChange={(e) => setV({ ...v, settled: e.target.value })} /></Field>
        <Field id="st-tds" label={t("ins.tds")}><Input id="st-tds" inputMode="decimal" value={v.tds} onChange={(e) => setV({ ...v, tds: e.target.value })} /></Field>
        <Field id="st-ref" label={t("ins.utr")} required><Input id="st-ref" value={v.reference} onChange={(e) => setV({ ...v, reference: e.target.value })} /></Field>
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button disabled={pending} onClick={() => run(() => asRun(settleClaimAction({ claimId, version, ...v, idempotencyKey: key.current } as never)), () => { key.current = newIdempotencyKey(); })}>{t("ins.settle")}</Button>
    </div>
  );
}

export function CancelClaimForm({ claimId, version }: { claimId: string; version: number }) {
  const { run, pending, error, t } = useRun();
  const [reason, setReason] = useState("");
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Field id="cc-r" label={t("common.reason")}><Input id="cc-r" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      <Button variant="ghost" disabled={pending || reason.trim().length < 3} onClick={() => run(() => asRun(cancelClaimAction({ claimId, version, reason })))}>{t("ins.cancelClaim")}</Button>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
    </div>
  );
}
