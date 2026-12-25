import { redirect } from "next/navigation";
import { loadPatientContext } from "@/shared/auth/patient";
import { getT } from "@/shared/i18n/server";
import { Section } from "@/shared/ui/display";
import { LoginForm } from "./login-form";

export default async function PatientLoginPage() {
  const ctx = await loadPatientContext();
  if (!ctx) redirect("/");
  if (ctx.session) redirect("/app");
  const { t } = await getT();
  const profile = await ctx.services.settings.get("clinic.profile");
  return (
    <Section title={profile.displayName || ctx.tenant.client.name}>
      <p className="mb-3 text-sm text-muted-foreground">{t("app.loginHint")}</p>
      <LoginForm />
    </Section>
  );
}
