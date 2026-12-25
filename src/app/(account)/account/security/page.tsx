import { currentUser } from "@/shared/auth/context";
import { getT } from "@/shared/i18n/server";
import { Alert, PageHeader } from "@/shared/ui/display";
import { TwoFactorSetup } from "./two-factor-setup";

export default async function SecurityPage() {
  const { t } = await getT();
  const user = await currentUser();
  return (
    <>
      <PageHeader title={t("auth.setupTwoFactorTitle")} />
      {user?.twoFactorEnabled ? <Alert tone="success">{t("auth.twoFactorOn")}</Alert> : <TwoFactorSetup />}
    </>
  );
}
