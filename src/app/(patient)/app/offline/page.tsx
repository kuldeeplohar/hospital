import { getT } from "@/shared/i18n/server";
import { Section } from "@/shared/ui/display";


export default async function OfflinePage() {
  const { t } = await getT();
  return <Section title={t("app.offlineTitle")}><p className="text-sm">{t("app.offline")}</p></Section>;
}
