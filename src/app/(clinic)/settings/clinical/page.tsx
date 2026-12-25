import { guardPage } from "@/shared/auth/page";
import { getT } from "@/shared/i18n/server";
import { PageHeader, Section } from "@/shared/ui/display";
import { RangesForm } from "./ranges-form";

export default async function ClinicalRangesPage() {
  const g = await guardPage({ permission: "settings.manage" });
  if (!g.ok) return g.element;
  const { t } = await getT();
  const s = await g.ctx.services.settings.get("clinical.ranges");
  return (
    <>
      <PageHeader title={t("settings.clinicalRanges")} description={t("settings.clinicalRangesHelp")} />
      <Section><RangesForm version={s._version} ranges={s.ranges} approvedBy={s.approvedByDoctor ?? ""} /></Section>
    </>
  );
}
