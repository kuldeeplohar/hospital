import { guardPage } from "@/shared/auth/page";
import { getT } from "@/shared/i18n/server";
import { PageHeader, Section } from "@/shared/ui/display";
import { NewPatientClient } from "./new-patient-client";

export default async function NewPatientPage() {
  const g = await guardPage({ permission: "patient.create", write: true });
  if (!g.ok) return g.element;
  const { t } = await getT();
  return (
    <>
      <PageHeader title={t("patient.new")} />
      <Section><NewPatientClient /></Section>
    </>
  );
}
