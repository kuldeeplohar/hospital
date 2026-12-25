import { guardPage } from "@/shared/auth/page";
import { formatIstTime, istDate } from "@/shared/dates";
import { getT } from "@/shared/i18n/server";
import { Badge, PageHeader, Section } from "@/shared/ui/display";
import { ReceptionClient } from "./reception-client";

export default async function ReceptionPage({ searchParams }: { searchParams: Promise<{ patientId?: string }> }) {
  const g = await guardPage({ permission: "opd.token.create" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { t, locale } = await getT();
  const sp = await searchParams;
  const [doctors, today] = await Promise.all([ctx.services.schedule.listDoctors({ activeOnly: true }), ctx.services.appointments.listDay({ businessDate: istDate(), branchId: ctx.actor.branchId })]);
  const preset = sp.patientId && /^[0-9a-f-]{36}$/i.test(sp.patientId) ? await ctx.services.repos.patients.findById(sp.patientId) : null;
  return (
    <>
      <PageHeader title={t("reception.title")} description={t("reception.searchHint")} />
      <ReceptionClient
        doctors={doctors.map((d) => ({ id: d.id, name: d.name, room: d.room }))}
        preset={preset ? { id: preset.id, name: preset.name, uhid: preset.uhid, phone: preset.phone } : null}
        canRegister={ctx.permissions.has("patient.create")}
        canBill={ctx.permissions.has("payment.collect") && ctx.tenant.modules.has("billing")}
        writable={ctx.tenant.access.mode !== "READ_ONLY"}
      />
      <Section title={t("reception.todayAppointments")} className="mt-4">
        {today.length === 0 ? <p className="text-sm text-muted-foreground">{t("common.none")}</p> : (
          <ul className="divide-y divide-border">
            {today.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span><span className="tabular-nums">{formatIstTime(a.startAt, locale)}</span> · <strong>{a.patientName}</strong> · {a.doctorName}</span>
                <Badge>{t(`appt.status.${a.status}`)}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
