import Link from "next/link";
import { redirect } from "next/navigation";
import { loadPatientContext } from "@/shared/auth/patient";
import { currentInstant, formatIstDateTime } from "@/shared/dates";
import { getT } from "@/shared/i18n/server";
import { formatPaise } from "@/shared/money";
import { Badge, Section } from "@/shared/ui/display";
import { patientSignOutAction } from "./actions";

/** Patient app home: one family member at a time; only final, signed or approved records are shown. */
export default async function PatientAppHome({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const ctx = await loadPatientContext();
  if (!ctx) redirect("/");
  if (!ctx.session) redirect("/app/login");
  const { t, locale } = await getT();
  const sp = await searchParams;
  const member = ctx.family.find((f) => f.id === sp.p) ?? ctx.family[0];
  if (!member) {
    return <Section title={t("app.title")}><p className="text-sm">{t("app.noRecords")}</p><form action={patientSignOutAction}><button className="underline" type="submit">{t("common.signOut")}</button></form></Section>;
  }
  const ids = await ctx.services.patients.historyIds(member.id);
  const modules = ctx.tenant.modules;
  const [appts, rx, invoices, labs] = await Promise.all([
    ctx.services.appointments.listForPatient(ids, 20),
    modules.has("prescriptions") ? ctx.services.prescriptions.listForPatient(ids, 20) : Promise.resolve([]),
    modules.has("billing") ? ctx.services.billing.listInvoices({ patientId: member.id, limit: 20 }) : Promise.resolve({ items: [] }),
    modules.has("lab") ? ctx.services.lab.list({ patientIds: ids, limit: 20 }) : Promise.resolve([]),
  ]);
  const now = currentInstant().getTime();
  const upcoming = appts.filter((a) => a.startAt.getTime() >= now && (a.status === "BOOKED" || a.status === "CONFIRMED"));
  const signed = rx.filter((r) => r.status === "SIGNED" && !r.supersededAt);
  const finals = invoices.items.filter((i) => i.status === "FINAL");
  const approved = labs.filter((l) => l.status === "APPROVED");
  // The patient sees only their own share; the part an insurer is still expected to pay is shown apart.
  const insurer = modules.has("insurance") ? await ctx.services.insurance.outstandingByInvoice(null, finals.map((i) => i.id)) : new Map<string, number>();
  const patientDue = (i: (typeof finals)[number]) => Math.max(0, i.duePaise - Math.min(i.duePaise, insurer.get(i.id) ?? 0));
  return (
    <div className="space-y-4">
      {ctx.family.length > 1 ? (
        <nav aria-label={t("app.family")} className="flex flex-wrap gap-2">
          {ctx.family.map((f) => <Link key={f.id} href={`/app?p=${f.id}`} aria-current={f.id === member.id ? "page" : undefined} className={`rounded-full border px-3 py-1 text-sm ${f.id === member.id ? "border-accent bg-accent text-white" : "border-border"}`}>{f.name}</Link>)}
        </nav>
      ) : null}
      <Section title={`${member.name} · ${member.uhid}`} actions={modules.has("website") ? <Link className="underline" href="/site/book">{t("app.book")}</Link> : null}>
        <h3 className="mb-1 font-semibold">{t("app.upcoming")}</h3>
        {upcoming.length ? <ul className="text-sm">{upcoming.map((a) => <li key={a.id}>{formatIstDateTime(a.startAt, locale)} · {a.doctorName}</li>)}</ul> : <p className="text-sm text-muted-foreground">{t("common.none")}</p>}
      </Section>
      <Section title={t("app.prescriptions")}>
        {signed.length ? <ul className="text-sm">{signed.map((r) => <li key={r.id}><a className="text-accent underline" href={`/app/pdf/prescription/${r.id}?p=${member.id}`}>{formatIstDateTime(r.signedAt ?? r.createdAt, locale)}</a></li>)}</ul> : <p className="text-sm text-muted-foreground">{t("common.none")}</p>}
      </Section>
      <Section title={t("app.reports")}>
        {approved.length ? <ul className="text-sm">{approved.map((l) => <li key={l.id}><a className="text-accent underline" href={`/app/pdf/lab/${l.id}?p=${member.id}`}>{l.number}</a> · {formatIstDateTime(l.approvedAt ?? l.createdAt, locale)}</li>)}</ul> : <p className="text-sm text-muted-foreground">{t("common.none")}</p>}
      </Section>
      <Section title={t("app.bills")}>
        {finals.length ? (
          <ul className="text-sm">{finals.map((i) => <li key={i.id}><a className="text-accent underline" href={`/app/pdf/invoice/${i.id}?p=${member.id}`}>{i.number}</a> · {formatPaise(i.totalPaise)} {patientDue(i) > 0 ? <Badge tone="warning">{t("bill.due")} {formatPaise(patientDue(i))}</Badge> : <Badge tone="success">{t("app.paid")}</Badge>}{insurer.get(i.id) ? <span className="text-muted-foreground"> · {t("ins.insurerDue")} {formatPaise(Math.min(i.duePaise, insurer.get(i.id) ?? 0))}</span> : null}</li>)}</ul>
        ) : <p className="text-sm text-muted-foreground">{t("common.none")}</p>}
      </Section>
      <form action={patientSignOutAction}><button className="text-sm underline" type="submit">{t("common.signOut")}</button></form>
      <p className="text-xs text-muted-foreground">{t("app.privacy")}</p>
    </div>
  );
}
