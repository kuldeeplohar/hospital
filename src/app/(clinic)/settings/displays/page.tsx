import { createControlRepositories } from "@/modules/platform/repositories/control.prisma.repository";
import { guardPage } from "@/shared/auth/page";
import { controlDb } from "@/shared/db/control";
import { getT } from "@/shared/i18n/server";
import { PageHeader, Section } from "@/shared/ui/display";
import { DisplayManager } from "./display-manager";

export default async function DisplaysPage() {
  const g = await guardPage({ permission: "display.manage" });
  if (!g.ok) return g.element;
  const { t } = await getT();
  const list = await createControlRepositories(controlDb()).displays.list(g.ctx.tenant.client.id);
  return (
    <>
      <PageHeader title={t("display.manage")} description={t("display.help")} />
      <Section><DisplayManager displays={list.map((d) => ({ token: d.token, label: d.label }))} /></Section>
    </>
  );
}
