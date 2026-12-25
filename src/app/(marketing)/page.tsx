import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { brand } from "@/shared/config/brand";
import { requestMeta } from "@/shared/auth/context";
import { env } from "@/shared/env";
import { getT } from "@/shared/i18n/server";
import { classifyHost } from "@/shared/tenancy/resolve";
import { Button } from "@/shared/ui/button";
import { LanguageSwitch } from "@/shared/ui/language-switch";

export default async function RootPage() {
  const meta = await requestMeta();
  const host = classifyHost(meta.host);
  if (host.kind === "admin") redirect("/admin");
  if (host.kind === "client" || env().SINGLE_TENANT) redirect("/site");
  const { t, locale } = await getT();
  const features = locale === "hi"
    ? ["अपॉइंटमेंट और टोकन", "पर्चा और बिलिंग", "व्हाट्सऐप बुकिंग", "फ़ार्मेसी और लैब", "आईपीडी और नर्सिंग", "हर क्लिनिक का अलग डेटाबेस"]
    : ["Appointments and tokens", "Prescriptions and billing", "WhatsApp booking", "Pharmacy and lab", "IPD and nursing", "Separate database for every clinic"];
  return (
    <main id="main" className="mx-auto max-w-4xl px-4 py-10">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3"><Image src={brand.logoPath} alt="" width={44} height={44} /><span className="text-2xl font-semibold">{brand.name}</span></div>
        <LanguageSwitch />
      </div>
      <h1 className="mt-10 text-3xl font-semibold sm:text-4xl">{t("brand.tagline")}</h1>
      <ul className="mt-6 grid gap-2 sm:grid-cols-2">
        {features.map((f) => <li key={f} className="rounded-md border border-border bg-surface px-4 py-3">{f}</li>)}
      </ul>
      <div className="mt-8"><Button asChild size="lg"><Link href={`mailto:${brand.supportEmail}`}>{locale === "hi" ? "डेमो के लिए संपर्क करें" : "Contact us for a demo"}</Link></Button></div>
    </main>
  );
}
