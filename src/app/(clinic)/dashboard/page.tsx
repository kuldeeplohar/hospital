import { MODULES } from "@/modules/registry";
import { guardPage } from "@/shared/auth/page";
import { getT } from "@/shared/i18n/server";
import { Badge, PageHeader, Section } from "@/shared/ui/display";

export default async function DashboardPage() {
  const g = await guardPage();
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { t } = await getT();
  return (
    <>
      <PageHeader title={t("menu.dashboard")} description={`${ctx.tenant.client.name} · ${t(`clientTypes.${ctx.tenant.client.type}`)}`} />
      <Section title={t("admin.modules")}>
        <ul className="flex flex-wrap gap-2">
          {MODULES.filter((m) => ctx.tenant.modules.has(m.key as never)).map((m) => (
            <li key={m.key}><Badge tone="accent">{m.number}. {t(m.nameKey)}</Badge></li>
          ))}
        </ul>
      </Section>
    </>
  );
}
