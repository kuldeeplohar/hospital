import Link from "next/link";
import { guardPage } from "@/shared/auth/page";
import { formatIstDateTime } from "@/shared/dates";
import { formatPaise } from "@/shared/money";
import { getT } from "@/shared/i18n/server";
import { Badge, PageHeader, Section } from "@/shared/ui/display";
import { AdmitForm, BedStatusButton, WardBedForm } from "./ipd-client";

const tone = (s: string) => (s === "AVAILABLE" ? "success" : s === "OCCUPIED" ? "info" : "warning") as "success" | "info" | "warning";

export default async function IpdPage() {
  const g = await guardPage({ permission: "ipd.view" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { t, locale } = await getT();
  const [wards, active] = await Promise.all([ctx.services.ipd.wards(ctx.actor.branchId), ctx.services.ipd.active(ctx.actor.branchId)]);
  const patients = await ctx.services.repos.patients.findManyByIds(active.map((a) => a.patientId));
  const can = (p: string) => ctx.permissions.has(p) && ctx.tenant.access.mode !== "READ_ONLY";
  const occupant = (bedId: string) => active.find((a) => a.stays.some((s) => s.bedId === bedId && !s.endAt));
  return (
    <>
      <PageHeader title={t("menu.ipd")} />
      <Section title={t("ipd.beds")} className="mb-4">
        {wards.map((w) => (
          <div key={w.id} className="mb-4">
            <h3 className="mb-2 font-semibold">{w.name} <span className="text-sm font-normal text-muted-foreground">{w.type} · {formatPaise(w.dailyChargePaise)}/{t("ipd.day")}</span></h3>
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
              {w.beds.map((b) => {
                const a = occupant(b.id);
                const p = a ? patients.find((x) => x.id === a.patientId) : null;
                return (
                  <li key={b.id} className="rounded-md border border-border bg-surface p-2 text-sm">
                    <p className="font-mono font-semibold">{b.code}</p>
                    <Badge tone={tone(b.status)}>{t(`ipd.bedStatus.${b.status}`)}</Badge>
                    {a ? <p className="mt-1"><Link className="text-accent underline" href={`/ipd/${a.id}`}>{p?.name}</Link></p> : null}
                    {!a && can("bed.manage") ? <BedStatusButton bedId={b.id} version={b.version} status={b.status} /> : null}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {can("bed.manage") ? <WardBedForm wards={wards.map((w) => ({ id: w.id, name: w.name }))} /> : null}
      </Section>
      {can("ipd.admit") ? <Section title={t("ipd.admit")} className="mb-4"><AdmitForm beds={wards.flatMap((w) => w.beds.filter((b) => b.status === "AVAILABLE").map((b) => ({ id: b.id, label: `${w.name} · ${b.code}` })))} /></Section> : null}
      <Section title={t("ipd.admitted")}>
        <ul className="divide-y divide-border">
          {active.map((a) => {
            const p = patients.find((x) => x.id === a.patientId);
            return <li key={a.id} className="py-2"><Link className="font-medium text-accent underline-offset-4 hover:underline" href={`/ipd/${a.id}`}>{a.number} · {p?.name}</Link> <span className="text-sm text-muted-foreground">{formatIstDateTime(a.admittedAt, locale)}</span></li>;
          })}
        </ul>
      </Section>
    </>
  );
}
