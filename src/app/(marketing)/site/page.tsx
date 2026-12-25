import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { brand } from "@/shared/config/brand";
import { currentTenant } from "@/shared/auth/context";
import { createTenantContainer } from "@/shared/container";
import { formatPaise } from "@/shared/money";
import { getT } from "@/shared/i18n/server";
import { Button } from "@/shared/ui/button";
import { LanguageSwitch } from "@/shared/ui/language-switch";

export async function generateMetadata(): Promise<Metadata> {
  const tenant = await currentTenant();
  return { title: tenant?.client.name ?? brand.name, robots: { index: true, follow: true } };
}

/** Public clinic website: doctor profiles, services, timings, map link, online booking. */
export default async function ClinicSite() {
  const tenant = await currentTenant();
  if (!tenant) redirect("/");
  if (!tenant.modules.has("website")) redirect("/login");
  const { t } = await getT();
  const services = createTenantContainer(tenant.db);
  const [profile, site, doctors] = await Promise.all([services.settings.get("clinic.profile"), services.settings.get("website"), services.schedule.listDoctors({ websiteOnly: true })]);
  return (
    <main id="main" className="mx-auto max-w-5xl px-4 py-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3"><Image src={brand.logoPath} alt="" width={40} height={40} /><span className="text-2xl font-semibold">{profile.displayName}</span></div>
        <div className="flex items-center gap-2"><LanguageSwitch /><Button asChild variant="secondary" size="sm"><Link href="/login">{t("site.staffLogin")}</Link></Button></div>
      </header>
      <section className="mt-10">
        <h1 className="text-3xl font-semibold sm:text-4xl">{site.headline}</h1>
        {site.about ? <p className="mt-3 max-w-2xl whitespace-pre-wrap text-lg text-muted-foreground">{site.about}</p> : null}
        {site.onlineBooking && doctors.length ? <Button asChild size="lg" className="mt-6"><Link href="/site/book">{t("site.bookNow")}</Link></Button> : null}
      </section>
      {doctors.length ? (
        <section className="mt-10">
          <h2 className="text-xl font-semibold">{t("site.doctors")}</h2>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {doctors.map((d) => (
              <li key={d.id} className="rounded-md border border-border bg-surface p-4">
                <p className="text-lg font-semibold">{d.name}</p>
                <p className="text-muted-foreground">{[d.qualification, d.specialization].filter(Boolean).join(" · ")}</p>
                {d.bio ? <p className="mt-2 whitespace-pre-wrap text-sm">{d.bio}</p> : null}
                {d.consultationFeePaise ? <p className="mt-2 text-sm">{t("site.fee")}: {formatPaise(d.consultationFeePaise)}</p> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {site.services.length ? (
        <section className="mt-10">
          <h2 className="text-xl font-semibold">{t("site.services")}</h2>
          <ul className="mt-3 grid gap-2 sm:grid-cols-3">{site.services.map((s) => <li key={s} className="rounded-md border border-border bg-surface px-3 py-2">{s}</li>)}</ul>
        </section>
      ) : null}
      <section className="mt-10 grid gap-4 sm:grid-cols-2">
        <div><h2 className="text-xl font-semibold">{t("site.timings")}</h2><p className="mt-2 whitespace-pre-wrap">{profile.timings ?? "—"}</p></div>
        <div>
          <h2 className="text-xl font-semibold">{t("site.address")}</h2>
          <p className="mt-2 whitespace-pre-wrap">{profile.address ?? "—"}</p>
          {profile.phone ? <p className="mt-1"><a className="text-accent underline" href={`tel:${profile.phone}`}>{profile.phone}</a></p> : null}
          {profile.mapUrl ? <p className="mt-1"><a className="text-accent underline" href={profile.mapUrl} target="_blank" rel="noopener noreferrer">{t("site.map")}</a></p> : null}
        </div>
      </section>
      <p className="mt-10 text-sm text-muted-foreground">{t("site.emergency")}</p>
    </main>
  );
}
