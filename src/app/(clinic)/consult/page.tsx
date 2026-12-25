import Link from "next/link";
import { guardPage } from "@/shared/auth/page";
import { getT } from "@/shared/i18n/server";
import { AutoRefresh } from "@/shared/ui/auto-refresh";
import { Badge, PageHeader, Section } from "@/shared/ui/display";
import { StateView } from "@/shared/ui/states";

export default async function ConsultHome() {
  const g = await guardPage({ permission: "prescription.write" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { t } = await getT();
  const doctor = ctx.staff ? await ctx.services.schedule.doctorForStaff(ctx.staff.id) : null;
  const queue = await ctx.services.opd.queue({ doctorId: doctor?.id, branchId: ctx.actor.branchId });
  return (
    <>
      <AutoRefresh seconds={15} />
      <PageHeader title={t("rx.title")} description={doctor ? doctor.name : undefined} />
      <p className="mb-3 text-sm text-muted-foreground">{t("rx.noRecordsAi")}</p>
      <Section title={t("rx.queue")}>
        {queue.length === 0 ? <StateView kind="empty" body={t("opd.empty")} /> : (
          <ul className="divide-y divide-border">
            {queue.map((q) => (
              <li key={q.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="flex items-center gap-3">
                  <span className="rounded bg-accent px-2 py-0.5 font-bold text-accent-foreground tabular-nums">{q.label}</span>
                  <Link className="font-medium text-accent underline-offset-4 hover:underline" href={`/consult/${q.encounterId}`}>{q.patientName}</Link>
                  <span className="font-mono text-sm text-muted-foreground">{q.patientUhid}</span>
                </span>
                <Badge tone={q.status === "IN_CONSULTATION" ? "success" : "neutral"}>{t(`opd.status.${q.status}`)}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
