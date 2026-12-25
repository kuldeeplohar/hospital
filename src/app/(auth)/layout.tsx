import type { ReactNode } from "react";
import Image from "next/image";
import { brand } from "@/shared/config/brand";
import { LanguageSwitch } from "@/shared/ui/language-switch";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main id="main" className="flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <div className="mb-6 flex items-center gap-3">
        <Image src={brand.logoPath} alt="" width={40} height={40} />
        <span className="text-xl font-semibold">{brand.name}</span>
      </div>
      <div className="w-full max-w-md rounded-md border border-border bg-surface p-6">{children}</div>
      <div className="mt-4"><LanguageSwitch /></div>
    </main>
  );
}
