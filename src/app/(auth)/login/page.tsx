import type { Metadata } from "next";
import { brand } from "@/shared/config/brand";
import { requestMeta } from "@/shared/auth/context";
import { getT } from "@/shared/i18n/server";
import { classifyHost, resolveTenantByHost } from "@/shared/tenancy/resolve";
import { StateView } from "@/shared/ui/states";
import { env } from "@/shared/env";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { t } = await getT();
  const meta = await requestMeta();
  const host = classifyHost(meta.host);
  let clinic: string = brand.name;
  if (host.kind === "client" || env().SINGLE_TENANT) {
    const tenant = await resolveTenantByHost(meta.host);
    if (!tenant) return <StateView kind="no-tenant" />;
    clinic = tenant.client.name;
  } else if (host.kind === "admin") {
    clinic = `${brand.name} — ${t("admin.title")}`;
  }
  const sp = await searchParams;
  return (
    <>
      <h1 className="text-2xl font-semibold">{t("auth.signInTitle")}</h1>
      <p className="mb-4 text-muted-foreground">{t("auth.signInSubtitle", { clinic })}</p>
      <LoginForm locked={sp.locked === "1"} />
    </>
  );
}
