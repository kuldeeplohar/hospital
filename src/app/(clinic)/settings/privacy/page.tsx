import { guardPage } from "@/shared/auth/page";
import { controlContainer } from "@/shared/control-container";
import { formatIstDateTime } from "@/shared/dates";
import { getT } from "@/shared/i18n/server";
import { Alert, Badge, PageHeader, Section } from "@/shared/ui/display";
import { DataRequestForm, ResolveRequest, SupportGrantActions } from "./privacy-client";

export default async function PrivacyPage() {
  const g = await guardPage({ permission: ["support.approve", "data.request"] });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { t, locale } = await getT();
  const writable = ctx.tenant.access.mode !== "READ_ONLY";
  const grants = ctx.permissions.has("support.approve") ? await controlContainer().support.list(ctx.tenant.client.id) : [];
  const requests = ctx.permissions.has("data.request") ? await ctx.services.patients.listDataRequests() : [];
  const patients = await ctx.services.repos.patients.findManyByIds([...new Set(requests.map((r) => r.patientId))]);
  return (
    <>
      <PageHeader title={t("privacy.title")} />
      <Alert tone="info" className="mb-4">{t("privacy.legalNote")}</Alert>
      {ctx.permissions.has("support.approve") ? (
        <Section title={t("settings.support")} className="mb-4">
          {grants.length === 0 ? <p className="text-sm text-muted-foreground">{t("common.none")}</p> : (
            <ul className="divide-y divide-border">
              {grants.map((gr) => {
                const active = gr.approvedAt && !gr.revokedAt && gr.expiresAt && gr.expiresAt > new Date();
                return (
                  <li key={gr.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <span>{formatIstDateTime(gr.requestedAt, locale)} · {gr.reason} <Badge tone={active ? "warning" : "neutral"}>{gr.revokedAt ? t("privacy.revoked") : active ? `${t("privacy.activeUntil")} ${formatIstDateTime(gr.expiresAt!, locale)}` : gr.approvedAt ? t("privacy.expired") : t("privacy.pending")}</Badge></span>
                    {writable && !gr.revokedAt && (!gr.approvedAt || active) ? <SupportGrantActions grantId={gr.id} pending={!gr.approvedAt} /> : null}
                  </li>
                );
              })}
            </ul>
          )}
        </Section>
      ) : null}
      {ctx.permissions.has("data.request") ? (
        <Section title={t("settings.dataRequests")}>
          {writable ? <DataRequestForm /> : null}
          <ul className="mt-4 divide-y divide-border">
            {requests.map((r) => {
              const p = patients.find((x) => x.id === r.patientId);
              return (
                <li key={r.id} className="space-y-1 py-2 text-sm">
                  <p><Badge>{t(`privacy.kinds.${r.kind}`)}</Badge> {p?.name} <span className="font-mono">{p?.uhid}</span> · {formatIstDateTime(r.createdAt, locale)} · <Badge tone={r.status === "OPEN" ? "warning" : "success"}>{r.status}</Badge></p>
                  {r.details ? <p className="text-muted-foreground">{r.details}</p> : null}
                  {r.resolution ? <p>{t("privacy.resolution")}: {r.resolution}</p> : null}
                  {r.status === "OPEN" && writable ? <ResolveRequest requestId={r.id} patientId={r.patientId} kind={r.kind} /> : null}
                </li>
              );
            })}
          </ul>
        </Section>
      ) : null}
    </>
  );
}
