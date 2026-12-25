import Link from "next/link";
import { guardPage } from "@/shared/auth/page";
import { currentInstant, formatIstTime } from "@/shared/dates";
import { getT } from "@/shared/i18n/server";
import { Badge, PageHeader, Section } from "@/shared/ui/display";

/** Nursing station: every admitted patient with today's due and recorded doses. */
export default async function NursingPage() {
  const g = await guardPage({ permission: "nursing.view" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { t, locale } = await getT();
  const active = await ctx.services.ipd.active(ctx.actor.branchId);
  const patients = await ctx.services.repos.patients.findManyByIds(active.map((a) => a.patientId));
  const mars = await Promise.all(active.map((a) => ctx.services.ipd.marForDay(a.id)));
  const now = currentInstant().getTime();
  return (
    <>
      <PageHeader title={t("menu.nursing")} />
      <div className="grid gap-3 lg:grid-cols-2">
        {active.map((a, i) => {
          const p = patients.find((x) => x.id === a.patientId);
          const due = mars[i]!.filter((m) => !m.recorded && m.scheduledAt.getTime() <= now);
          return (
            <Section key={a.id} title={<Link className="text-accent underline" href={`/ipd/${a.id}`}>{p?.name} · {a.number}</Link>}>
              {due.length ? <p className="mb-1 font-semibold text-warning">{t("ipd.dueNow")}: {due.length}</p> : null}
              <ul className="text-sm">{mars[i]!.map((m) => <li key={`${m.order.id}-${m.scheduledAt.toISOString()}`}>{formatIstTime(m.scheduledAt, locale)} {m.order.medicineName} {m.recorded ? <Badge tone="success">{m.recorded.status}</Badge> : null}</li>)}</ul>
            </Section>
          );
        })}
      </div>
    </>
  );
}
