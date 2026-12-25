import Link from "next/link";
import { guardPage } from "@/shared/auth/page";
import { getT } from "@/shared/i18n/server";
import { Button } from "@/shared/ui/button";
import { PageHeader, Section } from "@/shared/ui/display";
import { ProfileForm } from "./profile-form";

export default async function SettingsPage() {
  const g = await guardPage({ permission: "settings.view" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { t } = await getT();
  const profile = await ctx.services.settings.get("clinic.profile");
  const canManage = ctx.permissions.has("settings.manage");
  const links: { href: string; label: string; perm: string }[] = [
    { href: "/settings/staff", label: t("menu.staff"), perm: "staff.view" },
    { href: "/settings/roles", label: t("menu.roles"), perm: "role.manage" },
    { href: "/settings/audit", label: t("menu.audit"), perm: "audit.view" },
    { href: "/settings/clinical", label: t("settings.clinicalRanges"), perm: "settings.manage" },
    { href: "/settings/privacy", label: t("settings.support"), perm: "support.approve" },
    { href: "/settings/displays", label: t("settings.displays"), perm: "display.manage" },
    { href: "/api/export", label: t("settings.export"), perm: "data.export" },
  ];
  return (
    <>
      <PageHeader title={t("settings.title")} />
      <div className="mb-4 flex flex-wrap gap-2">
        {links.filter((l) => ctx.permissions.has(l.perm)).map((l) => (
          <Button key={l.href} asChild variant="secondary" size="sm">
            {l.href.startsWith("/api/") ? <a href={l.href}>{l.label}</a> : <Link href={l.href}>{l.label}</Link>}
          </Button>
        ))}
      </div>
      <Section title={t("settings.clinicProfile")}>
        <ProfileForm
          canManage={canManage}
          version={profile._version}
          initial={{
            displayName: profile.displayName, address: profile.address ?? "", phone: profile.phone ?? "", email: profile.email ?? "",
            mapUrl: profile.mapUrl ?? "", timings: profile.timings ?? "", gstin: profile.gstin ?? "", stateCode: profile.stateCode ?? "",
          }}
        />
      </Section>
    </>
  );
}
