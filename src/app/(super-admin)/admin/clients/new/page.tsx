import { requirePlatformPage } from "@/shared/auth/platform";
import { rootHost } from "@/shared/env";
import { getT } from "@/shared/i18n/server";
import { PageHeader } from "@/shared/ui/display";
import { NewClientForm } from "./new-client-form";

export default async function NewClientPage() {
  await requirePlatformPage();
  const { t } = await getT();
  return (
    <>
      <PageHeader title={t("admin.newClient")} />
      <NewClientForm rootHostname={rootHost().split(":")[0] ?? "localhost"} />
    </>
  );
}
