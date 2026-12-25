import { guardPage } from "@/shared/auth/page";
import { formatPaise } from "@/shared/money";
import { getT } from "@/shared/i18n/server";
import { Badge, PageHeader, Section } from "@/shared/ui/display";
import { LeadForm, LeadStatus, PackageForm } from "./leads-client";

export default async function LeadsPage() {
  const g = await guardPage({ permission: "lead.view" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { t } = await getT();
  const [leads, packages] = await Promise.all([ctx.services.leads.list(), ctx.services.leads.packages()]);
  const can = (p: string) => ctx.permissions.has(p) && ctx.tenant.access.mode !== "READ_ONLY";
  return (
    <>
      <PageHeader title={t("menu.leads")} />
      {can("lead.manage") ? <Section title={t("leads.new")} className="mb-4"><LeadForm /></Section> : null}
      <Section title={t("leads.list")} className="mb-4">
        <ul className="divide-y divide-border">
          {leads.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span><strong>{l.name}</strong> {l.phone ? `· ${l.phone}` : ""} · {l.source} {l.interest ? `· ${l.interest}` : ""} {l.followUpDate ? `· ${t("leads.followUp")} ${l.followUpDate}` : ""}</span>
              <span className="flex items-center gap-2"><Badge tone={l.status === "CONVERTED" ? "success" : l.status === "LOST" ? "neutral" : "info"}>{t(`leads.status.${l.status}`)}</Badge>{can("lead.manage") ? <LeadStatus leadId={l.id} version={l.version} status={l.status} /> : null}</span>
            </li>
          ))}
        </ul>
      </Section>
      <Section title={t("leads.packages")}>
        <ul className="mb-3 space-y-1 text-sm">{packages.map((p) => <li key={p.id}><strong>{p.name}</strong> — {formatPaise(p.pricePaise)} {p.services.length ? `(${p.services.join(", ")})` : ""}</li>)}</ul>
        {can("package.manage") ? <PackageForm /> : null}
      </Section>
    </>
  );
}
