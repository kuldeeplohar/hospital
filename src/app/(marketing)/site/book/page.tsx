import { redirect } from "next/navigation";
import { currentTenant } from "@/shared/auth/context";
import { createTenantContainer } from "@/shared/container";
import { getT } from "@/shared/i18n/server";
import { BookingWizard } from "./booking-wizard";

export default async function SiteBookPage() {
  const tenant = await currentTenant();
  if (!tenant || !tenant.modules.has("website")) redirect("/");
  const { t } = await getT();
  const services = createTenantContainer(tenant.db);
  const [site, doctors, consent, profile] = await Promise.all([services.settings.get("website"), services.schedule.listDoctors({ websiteOnly: true }), services.settings.get("consent.text"), services.settings.get("clinic.profile")]);
  if (!site.onlineBooking) redirect("/site");
  return (
    <main id="main" className="mx-auto max-w-2xl px-4 py-8">
      <h1 className="text-2xl font-semibold">{profile.displayName} — {t("site.bookNow")}</h1>
      <BookingWizard doctors={doctors.map((d) => ({ id: d.id, name: d.name, specialization: d.specialization }))} consentText={consent.essential} />
    </main>
  );
}
