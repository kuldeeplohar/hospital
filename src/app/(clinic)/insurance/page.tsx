import Link from "next/link";
import { CLAIM_STATUSES } from "@/modules/insurance/domain/types";
import { guardPage } from "@/shared/auth/page";
import { formatIstDateTime } from "@/shared/dates";
import { getT } from "@/shared/i18n/server";
import { formatPaise } from "@/shared/money";
import { Badge, PageHeader, Section } from "@/shared/ui/display";
import { InsurerForm, PolicyForm } from "./insurance-client";
import { claimTone } from "./tone";

export default async function InsurancePage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const g = await guardPage({ permission: "insurance.view" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { t, locale } = await getT();
  const sp = await searchParams;
  const status = sp.status && (CLAIM_STATUSES as readonly string[]).includes(sp.status) ? sp.status : undefined;
  const [claims, insurers] = await Promise.all([ctx.services.insurance.listClaims(status), ctx.services.insurance.insurers()]);
  const patients = await ctx.services.repos.patients.findManyByIds(claims.map((c) => c.patientId));
  const canManage = ctx.permissions.has("insurance.manage") && ctx.tenant.access.mode !== "READ_ONLY";
  return (
    <>
      <PageHeader title={t("menu.insurance")} description={t("ins.hint")} />
      <Section title={t("ins.claims")} className="mb-4" actions={
        <span className="flex flex-wrap gap-2 text-sm">
          <Link className={!status ? "font-semibold" : "underline"} href="/insurance">{t("common.all")}</Link>
          {CLAIM_STATUSES.map((s) => <Link key={s} className={status === s ? "font-semibold" : "underline"} href={`/insurance?status=${s}`}>{t(`ins.status.${s}`)}</Link>)}
        </span>
      }>
        {claims.length === 0 ? <p className="text-sm text-muted-foreground">{t("common.none")}</p> : (
          <ul className="divide-y divide-border text-sm">
            {claims.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span><Link className="font-semibold text-accent underline" href={`/insurance/claims/${c.id}`}>{c.number}</Link> · {patients.find((p) => p.id === c.patientId)?.name} · {formatPaise(c.claimedPaise)}{c.approvedPaise !== null ? ` → ${formatPaise(c.approvedPaise)}` : ""}</span>
                <span className="flex items-center gap-2"><Badge tone={claimTone(c.status)}>{t(`ins.status.${c.status}`)}</Badge>{c.submittedAt ? <span className="text-muted-foreground">{formatIstDateTime(c.submittedAt, locale)}</span> : null}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>
      {canManage ? (
        <>
          <Section title={t("ins.addPolicy")} className="mb-4"><PolicyForm insurers={insurers.filter((i) => i.active).map((i) => ({ id: i.id, name: i.name }))} /></Section>
          <Section title={t("ins.insurers")}>
            <ul className="mb-3 text-sm">{insurers.map((i) => <li key={i.id}>{i.name} · {t(`ins.kinds.${i.kind}`)} · {i.requiredDocs.map((d) => t(`ins.docs.${d}`)).join(", ") || "—"}</li>)}</ul>
            <InsurerForm />
          </Section>
        </>
      ) : null}
    </>
  );
}
