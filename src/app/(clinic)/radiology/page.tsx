import { guardPage } from "@/shared/auth/page";
import { formatIstDateTime } from "@/shared/dates";
import { getT } from "@/shared/i18n/server";
import { Badge, PageHeader, Section } from "@/shared/ui/display";
import { RadiologyOrderForm, RadiologyRow } from "./radiology-client";

export default async function RadiologyPage() {
  const g = await guardPage({ permission: "radiology.view" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { t, locale } = await getT();
  const orders = await ctx.services.radiology.list(50);
  const patients = await ctx.services.repos.patients.findManyByIds([...new Set(orders.map((o) => o.patientId))]);
  const can = (p: string) => ctx.permissions.has(p) && ctx.tenant.access.mode !== "READ_ONLY";
  return (
    <>
      <PageHeader title={t("menu.radiology")} />
      {can("radiology.order") ? <Section title={t("lab.newOrder")} className="mb-4"><RadiologyOrderForm /></Section> : null}
      <Section>
        <ul className="divide-y divide-border">
          {orders.map((o) => {
            const p = patients.find((x) => x.id === o.patientId);
            return (
              <li key={o.id} className="space-y-2 py-3">
                <p className="flex flex-wrap items-center gap-2"><span className="font-mono">{o.number}</span> <strong>{p?.name}</strong> · {o.modality}: {o.studyName} <Badge tone={o.status === "APPROVED" ? "success" : "info"}>{o.status}</Badge> <span className="text-sm text-muted-foreground">{formatIstDateTime(o.createdAt, locale)}</span></p>
                <RadiologyRow order={{ id: o.id, version: o.version, status: o.status, reportText: o.reportText, files: o.files.map((f) => ({ id: f.id, fileName: f.fileName })) }} canUpload={can("radiology.upload")} canReport={can("radiology.report")} />
              </li>
            );
          })}
        </ul>
      </Section>
    </>
  );
}
