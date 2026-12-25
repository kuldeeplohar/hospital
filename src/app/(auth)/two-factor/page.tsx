import type { Metadata } from "next";
import { getT } from "@/shared/i18n/server";
import { TotpForm } from "./totp-form";

export const metadata: Metadata = { title: "Two-step verification" };

export default async function TwoFactorPage() {
  const { t } = await getT();
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold">{t("auth.twoFactorTitle")}</h1>
      <TotpForm />
    </>
  );
}
