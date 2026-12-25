import type { Metadata, Viewport } from "next";
import { getT } from "@/shared/i18n/server";
import { LanguageSwitch } from "@/shared/ui/language-switch";
import { RegisterServiceWorker } from "./register-sw";

export const metadata: Metadata = { manifest: "/app/manifest.webmanifest", robots: { index: false, follow: false } };
export const viewport: Viewport = { themeColor: "#0f766e" };

/** Installable patient app shell (phone-first). */
export default async function PatientAppLayout({ children }: { children: React.ReactNode }) {
  const { t } = await getT();
  return (
    <div className="mx-auto min-h-dvh max-w-xl p-4">
      <header className="mb-4 flex items-center justify-between gap-2">
        <span className="text-lg font-semibold">{t("app.title")}</span>
        <LanguageSwitch />
      </header>
      <main>{children}</main>
      <RegisterServiceWorker />
    </div>
  );
}
