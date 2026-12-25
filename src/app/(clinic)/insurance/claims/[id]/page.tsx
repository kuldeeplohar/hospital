import Link from "next/link";
import { guardPage } from "@/shared/auth/page";
import { formatIstDateTime } from "@/shared/dates";
import { getT } from "@/shared/i18n/server";
import { formatPaise } from "@/shared/money";
import { Alert, Badge, PageHeader, Section } from "@/shared/ui/display";
import { AnswerForm, AttachDocument, CancelClaimForm, DecisionForm, QueryForm, SettleForm, SubmitClaimButton } from "../../insurance-client";
import { claimTone } from "../../tone";

export default async function ClaimPage({ params }: { params: Promise<{ id: string }> }) {
  const g = await guardPage({ permission: "insurance.view" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { id } = await params;
  const { t, locale } = await getT();
  const c = await ctx.services.insurance.getClaim(id);
  const [patient, policy, docs, queries, split, missing] = await Promise.all([
    ctx.services.patients.get(c.patientId), ctx.services.repos.insurance.findPolicy(c.policyId), ctx.services.insurance.documents(c.id), ctx.services.insurance.queries(c.id),
    ctx.services.insurance.dueSplit(c.invoiceId), ctx.services.insurance.missingFor(c),
  ]);
  const insurer = policy ? await ctx.services.repos.insurance.findInsurer(policy.insurerId) : null;
  const ids = await ctx.services.patients.historyIds(c.patientId);
  const patientDocs = ctx.permissions.has("patient.documents") ? await ctx.services.repos.patients.documents(ids) : [];
  const can = ctx.permissions.has("claim.manage") && ctx.tenant.access.mode !== "READ_ONLY";
  const docName = (docId: string) => patientDocs.find((d) => d.id === docId)?.fileName ?? docId.slice(0, 8);
  return (
    <>
      <PageHeader
        title={<>{c.number} <Badge tone={claimTone(c.status)}>{t(`ins.status.${c.status}`)}</Badge></>}
        description={<><Link className="text-accent underline" href={`/patients/${patient.id}`}>{patient.name}</Link> · {insurer?.name} · {policy?.policyNumber} · <Link className="underline" href={`/billing/${c.invoiceId}`}>{t("bill.invoice")}</Link></>}
      />
      <div className="grid gap-4 xl:grid-cols-2">
        <Section title={t("ins.amounts")}>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-muted-foreground">{t("ins.claimAmount")}</dt><dd>{formatPaise(c.claimedPaise)}</dd>
            <dt className="text-muted-foreground">{t("ins.approved")}</dt><dd>{c.approvedPaise === null ? "—" : formatPaise(c.approvedPaise)}</dd>
            <dt className="text-muted-foreground">{t("ins.settledAmount")}</dt><dd>{formatPaise(c.settledPaise)}{c.tdsPaise ? ` + ${t("ins.tds")} ${formatPaise(c.tdsPaise)}` : ""}</dd>
            {c.disallowedPaise ? <><dt className="text-muted-foreground">{t("ins.shortfall")}</dt><dd>{formatPaise(c.disallowedPaise)}</dd></> : null}
            {c.settlementRef ? <><dt className="text-muted-foreground">{t("ins.utr")}</dt><dd>{c.settlementRef}</dd></> : null}
          </dl>
          {c.closeReason ? <Alert tone="info" className="mt-2">{c.closeReason}</Alert> : null}
        </Section>
        <Section title={t("ins.dueSplit")}>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-muted-foreground">{t("ins.billDue")}</dt><dd>{formatPaise(split.due)}</dd>
            <dt className="text-muted-foreground">{t("ins.insurerDue")}</dt><dd><strong>{formatPaise(split.insurer)}</strong></dd>
            <dt className="text-muted-foreground">{t("ins.patientDue")}</dt><dd><strong>{formatPaise(split.patient)}</strong></dd>
            <dt className="text-muted-foreground">{t("ins.paidByInsurer")}</dt><dd>{formatPaise(split.paidByInsurer)}</dd>
          </dl>
        </Section>
      </div>
      <Section title={t("ins.documents")} className="mt-4">
        {missing.length ? <Alert tone="warning" className="mb-2">{t("ins.missing")}: {missing.map((k) => t(`ins.docs.${k}`)).join(", ")}</Alert> : <Alert tone="success" className="mb-2">{t("ins.docsComplete")}</Alert>}
        <ul className="mb-2 text-sm">{docs.map((d) => <li key={d.id}>{t(`ins.docs.${d.kind}`)} · {docName(d.documentId)}</li>)}</ul>
        {can && (c.status === "DRAFT" || c.status === "QUERY") ? <AttachDocument claimId={c.id} documents={patientDocs.map((d) => ({ id: d.id, name: d.fileName }))} /> : null}
      </Section>
      {queries.length || (can && (c.status === "SUBMITTED" || c.status === "QUERY")) ? (
        <Section title={t("ins.queries")} className="mt-4">
          <ul className="mb-2 space-y-2 text-sm">
            {queries.map((q) => (
              <li key={q.id}>
                <p><strong>{formatIstDateTime(q.raisedAt, locale)}:</strong> {q.question}</p>
                {q.response ? <p className="pl-3 text-muted-foreground">↳ {q.response}</p> : can ? <AnswerForm claimId={c.id} queryId={q.id} /> : null}
              </li>
            ))}
          </ul>
          {can && (c.status === "SUBMITTED" || c.status === "QUERY") ? <QueryForm claimId={c.id} version={c.version} /> : null}
        </Section>
      ) : null}
      {can && c.status === "DRAFT" ? <Section title={t("ins.submit")} className="mt-4"><SubmitClaimButton claimId={c.id} version={c.version} /></Section> : null}
      {can && (c.status === "SUBMITTED" || c.status === "QUERY") ? <Section title={t("ins.decision")} className="mt-4"><DecisionForm claimId={c.id} version={c.version} /></Section> : null}
      {can && c.status === "APPROVED" ? <Section title={t("ins.settle")} className="mt-4"><SettleForm claimId={c.id} version={c.version} /></Section> : null}
      {can && ["DRAFT", "SUBMITTED", "QUERY", "APPROVED"].includes(c.status) ? <Section title={t("ins.cancelClaim")} className="mt-4"><CancelClaimForm claimId={c.id} version={c.version} /></Section> : null}
    </>
  );
}
