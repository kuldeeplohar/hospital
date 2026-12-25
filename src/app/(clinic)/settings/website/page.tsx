import Link from "next/link";
import { guardPage } from "@/shared/auth/page";
import { getT } from "@/shared/i18n/server";
import { PageHeader, Section } from "@/shared/ui/display";
import { WebsiteForm } from "./website-form";

export default async function WebsiteSettingsPage() {
  const g = await guardPage({ permission: "website.manage" });
  if (!g.ok) return g.element;
  const { t } = await getT();
  const s = await g.ctx.services.settings.get("website");
  return (
    <>
      <PageHeader title={t("site.settings")} actions={<Link className="text-accent underline" href="/site" target="_blank">{t("common.view")}</Link>} />
      <Section><WebsiteForm version={s._version} initial={{ onlineBooking: s.onlineBooking, headline: s.headline, about: s.about, services: s.services.join("\n") }} /></Section>
    </>
  );
}
