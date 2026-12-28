import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { MODULES } from "@/modules/registry";
import { brand } from "@/shared/config/brand";
import { loadClinicContext, requestMeta } from "@/shared/auth/context";
import { failureElement } from "@/shared/auth/page";
import { getT } from "@/shared/i18n/server";
import { homePathForHost } from "@/shared/tenancy/home";
import { AppNav, type NavItem } from "@/shared/ui/app-nav";
import { Button } from "@/shared/ui/button";
import { IdleLock } from "@/shared/ui/idle-lock";
import { LanguageSwitch } from "@/shared/ui/language-switch";
import { OfflineBanner } from "@/shared/ui/offline-banner";
import { signOutAction } from "../(auth)/actions";
import { BranchSwitcher } from "./settings/branches/branch-client";

export default async function ClinicLayout({ children }: { children: ReactNode }) {
  // Clinic pages do not exist on the admin host: send platform users to their console instead of "clinic not found".
  if (homePathForHost((await requestMeta()).host) === "/admin") redirect("/admin");
  const loaded = await loadClinicContext();
  if (!loaded.ok) return <main id="main" className="p-6">{failureElement(loaded.failure)}</main>;
  const { ctx } = loaded;
  const { t } = await getT();
  const items: NavItem[] = MODULES.filter((m) => ctx.tenant.modules.has(m.key as never))
    .flatMap((m) => m.menu)
    .filter((item) => ctx.permissions.has(item.permission))
    .sort((a, b) => (a.href === "/dashboard" ? -1 : b.href === "/dashboard" ? 1 : 0))
    .map(({ href, labelKey, icon }) => ({ href, labelKey, icon }));
  const access = ctx.tenant.access;
  return (
    <div className="min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:bg-surface focus:p-2">
        {t("common.skipToContent")}
      </a>
      <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border bg-surface px-3 no-print">
        <AppNav items={items} mode="mobile" />
        <Link href="/dashboard" className="flex min-w-0 items-center gap-2">
          <Image src={brand.logoPath} alt="" width={32} height={32} />
          <span className="truncate font-semibold">{ctx.tenant.client.name}</span>
        </Link>
        <div className="ml-auto flex items-center gap-2">
          {ctx.branches.length > 1 ? <BranchSwitcher branches={ctx.branches.map((b) => ({ id: b.id, name: b.name }))} current={ctx.actor.branchId} /> : null}
          <div className="hidden sm:block"><LanguageSwitch /></div>
          <Link href="/account" className="hidden max-w-40 truncate text-sm text-muted-foreground hover:underline md:block">{ctx.actor.name}</Link>
          <form action={signOutAction}>
            <Button type="submit" variant="secondary" size="sm">{t("common.signOut")}</Button>
          </form>
        </div>
      </header>
      <OfflineBanner />
      {access.mode === "NOTICE" ? (
        <div role="status" className="bg-warning-soft px-4 py-2 text-warning no-print">{t("states.noticeBanner", { days: access.daysLeft ?? 0 })}</div>
      ) : null}
      {access.mode === "READ_ONLY" ? (
        <div role="status" className="bg-warning-soft px-4 py-2 text-warning no-print">{t("states.readOnlyBody")}</div>
      ) : null}
      {ctx.actor.isSupport ? (
        <div role="status" className="bg-info-soft px-4 py-2 text-info no-print">Support access (read-only, logged)</div>
      ) : null}
      <div className="mx-auto flex max-w-[1536px] gap-6 px-3 py-4 lg:px-6">
        <aside className="hidden w-60 shrink-0 lg:block no-print"><AppNav items={items} mode="desktop" /></aside>
        <main id="main" className="min-w-0 flex-1">{children}</main>
      </div>
      <IdleLock minutes={15} signOut={signOutAction} />
    </div>
  );
}
