import { guardPage } from "@/shared/auth/page";
import { getT } from "@/shared/i18n/server";
import { Alert, PageHeader, Section } from "@/shared/ui/display";

/** ABHA / ABDM status. Never presented as ready: the official sandbox and approval process come first. */
export default async function AbdmPage() {
  const g = await guardPage({ permission: "abdm.manage" });
  if (!g.ok) return g.element;
  const { t } = await getT();
  const status = g.ctx.services.abdm.status();
  return (
    <>
      <PageHeader title={t("abdm.title")} />
      <Section>
        <Alert tone="warning" title={status.connected ? t("abdm.sandbox") : t("abdm.notConnected")}>{t("abdm.body")}</Alert>
        <ul className="mt-3 list-disc pl-5 text-sm">
          <li>{t("abdm.step1")}</li>
          <li>{t("abdm.step2")}</li>
          <li>{t("abdm.step3")}</li>
        </ul>
      </Section>
    </>
  );
}
