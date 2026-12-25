import Link from "next/link";
import { guardPage } from "@/shared/auth/page";
import { addDays, formatDate, formatIstTime, isIsoDate, istDate } from "@/shared/dates";
import { getT } from "@/shared/i18n/server";
import { Badge, PageHeader, Section } from "@/shared/ui/display";
import { OtRoomForm, ScheduleSurgeryForm } from "./ot-client";

const statusTone = (s: string) => (s === "IN_PROGRESS" ? "warning" : s === "COMPLETED" ? "success" : s === "CANCELLED" ? "neutral" : "info") as "warning" | "success" | "neutral" | "info";

/** OT calendar: one column per room for the chosen day. */
export default async function OtPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const g = await guardPage({ permission: "ot.view" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { t, locale } = await getT();
  const sp = await searchParams;
  const date = sp.date && isIsoDate(sp.date) ? sp.date : istDate();
  const [rooms, surgeries, doctors] = await Promise.all([ctx.services.ot.rooms(), ctx.services.ot.day(date), ctx.services.schedule.listDoctors()]);
  const patients = await ctx.services.repos.patients.findManyByIds(surgeries.map((s) => s.patientId));
  const docName = (id: string | null) => doctors.find((d) => d.id === id)?.name ?? "";
  const canSchedule = ctx.permissions.has("ot.schedule") && ctx.tenant.access.mode !== "READ_ONLY";
  const activeRooms = rooms.filter((r) => r.active);
  return (
    <>
      <PageHeader
        title={t("menu.ot")}
        description={formatDate(date, locale)}
        actions={<span className="flex gap-2"><Link className="underline" href={`/ot?date=${addDays(date, -1)}`}>← {t("common.previous")}</Link><Link className="underline" href="/ot">{t("common.today")}</Link><Link className="underline" href={`/ot?date=${addDays(date, 1)}`}>{t("common.next")} →</Link></span>}
      />
      <div className="mb-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {activeRooms.map((r) => (
          <Section key={r.id} title={r.name}>
            {surgeries.filter((s) => s.roomId === r.id).length === 0 ? <p className="text-sm text-muted-foreground">{t("ot.free")}</p> : (
              <ul className="space-y-2 text-sm">
                {surgeries.filter((s) => s.roomId === r.id).map((s) => (
                  <li key={s.id} className={s.status === "CANCELLED" ? "opacity-60 line-through" : ""}>
                    <Link className="font-semibold text-accent underline" href={`/ot/${s.id}`}>{formatIstTime(s.scheduledStart, locale)}–{formatIstTime(s.scheduledEnd, locale)}</Link>{" "}
                    <Badge tone={statusTone(s.status)}>{t(`ot.status.${s.status}`)}</Badge> {s.emergency ? <Badge tone="danger">{t("ot.emergency")}</Badge> : null}
                    <div>{s.procedure} · {patients.find((p) => p.id === s.patientId)?.name}</div>
                    <div className="text-muted-foreground">{docName(s.surgeonId)}{s.anaesthetistId ? ` · ${docName(s.anaesthetistId)}` : ""}</div>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        ))}
      </div>
      {canSchedule ? (
        <>
          <Section title={t("ot.schedule")} className="mb-4"><ScheduleSurgeryForm rooms={activeRooms.map((r) => ({ id: r.id, name: r.name }))} doctors={doctors.filter((d) => d.active).map((d) => ({ id: d.id, name: d.name }))} date={date} /></Section>
          <Section title={t("ot.rooms")}><OtRoomForm /></Section>
        </>
      ) : null}
    </>
  );
}
