import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { brand } from "@/shared/config/brand";
import { loadPlatformActor } from "@/shared/auth/platform";
import { getT } from "@/shared/i18n/server";
import { Button } from "@/shared/ui/button";
import { LanguageSwitch } from "@/shared/ui/language-switch";
import { StateView } from "@/shared/ui/states";
import { redirect } from "next/navigation";
import { signOutAction } from "../(auth)/actions";

export default async function SuperAdminLayout({ children }: { children: ReactNode }) {
  const r = await loadPlatformActor();
  if (!r.ok) {
    if (r.reason === "UNAUTHENTICATED") redirect("/login");
    if (r.reason === "TWO_FACTOR_SETUP") redirect("/account/security?setup=1");
    return <main id="main" className="p-6"><StateView kind="forbidden" /></main>;
  }
  const { t } = await getT();
  return (
    <div className="min-h-dvh">
      <header className="flex h-16 items-center gap-3 border-b border-border bg-surface px-4">
        <Image src={brand.logoPath} alt="" width={32} height={32} />
        <span className="font-semibold">{brand.name} · {t("admin.title")}</span>
        <nav aria-label={t("common.menu")} className="ml-4 hidden gap-4 sm:flex">
          <Link className="underline-offset-4 hover:underline" href="/admin">{t("menu.clients")}</Link>
          <Link className="underline-offset-4 hover:underline" href="/admin/audit">{t("menu.platformAudit")}</Link>
          <Link className="underline-offset-4 hover:underline" href="/account">{t("menu.account")}</Link>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <LanguageSwitch />
          <form action={signOutAction}><Button type="submit" variant="secondary" size="sm">{t("common.signOut")}</Button></form>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}
