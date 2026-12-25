import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { brand } from "@/shared/config/brand";
import { currentSession } from "@/shared/auth/context";
import { getT } from "@/shared/i18n/server";
import { Button } from "@/shared/ui/button";
import { LanguageSwitch } from "@/shared/ui/language-switch";
import { signOutAction } from "../(auth)/actions";

export default async function AccountLayout({ children }: { children: ReactNode }) {
  const session = await currentSession();
  if (!session) redirect("/login");
  const { t } = await getT();
  return (
    <div className="min-h-dvh">
      <header className="flex h-16 items-center gap-3 border-b border-border bg-surface px-4">
        <Link href="/" className="flex items-center gap-2"><Image src={brand.logoPath} alt="" width={32} height={32} /><span className="font-semibold">{brand.name}</span></Link>
        <div className="ml-auto flex items-center gap-2">
          <LanguageSwitch />
          <form action={signOutAction}><Button type="submit" variant="secondary" size="sm">{t("common.signOut")}</Button></form>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-3xl px-4 py-6">{children}</main>
    </div>
  );
}
