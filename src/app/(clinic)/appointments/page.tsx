import Link from "next/link";
import { guardPage } from "@/shared/auth/page";
import { formatIstTime, isIsoDate, istDate } from "@/shared/dates";
import { getT } from "@/shared/i18n/server";
import { Button } from "@/shared/ui/button";
import { Badge, PageHeader, Table, Td, Th } from "@/shared/ui/display";
import { Input, Select } from "@/shared/ui/form-controls";
import { StateView } from "@/shared/ui/states";
import { AppointmentActions } from "./appointment-actions";
import { VideoButton } from "./video-button";

const tone = (s: string) => (["COMPLETED", "CHECKED_IN", "IN_CONSULTATION"].includes(s) ? "success" : ["CANCELLED", "NO_SHOW", "EXPIRED"].includes(s) ? "neutral" : "info") as "success" | "neutral" | "info";

export default async function AppointmentsPage({ searchParams }: { searchParams: Promise<{ date?: string; doctorId?: string }> }) {
  const g = await guardPage({ permission: "appointment.view" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { t, locale } = await getT();
  const sp = await searchParams;
  const date = sp.date && isIsoDate(sp.date) ? sp.date : istDate();
  const doctorId = sp.doctorId && /^[0-9a-f-]{36}$/i.test(sp.doctorId) ? sp.doctorId : undefined;
  const [list, doctors] = await Promise.all([ctx.services.appointments.listDay({ businessDate: date, doctorId, branchId: ctx.actor.branchId }), ctx.services.schedule.listDoctors({ activeOnly: true })]);
  const writable = ctx.tenant.access.mode !== "READ_ONLY";
  const canVideo = writable && ctx.tenant.modules.has("extensions") && ctx.permissions.has("video.consult") && ctx.services.video.enabled();
  return (
    <>
      <PageHeader
        title={t("appt.title")}
        actions={
          <>
            <Button asChild variant="secondary"><Link href={`/appointments/print?date=${date}${doctorId ? `&doctorId=${doctorId}` : ""}`}>{t("appt.printList")}</Link></Button>
            {ctx.permissions.has("appointment.create") && writable ? <Button asChild><Link href="/appointments/new">{t("appt.new")}</Link></Button> : null}
          </>
        }
      />
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <div><label htmlFor="date" className="mb-1 block text-sm font-semibold">{t("appt.date")}</label><Input id="date" name="date" type="date" defaultValue={date} className="w-auto" /></div>
        <div>
          <label htmlFor="doctorId" className="mb-1 block text-sm font-semibold">{t("appt.doctor")}</label>
          <Select id="doctorId" name="doctorId" defaultValue={doctorId ?? ""} className="w-auto"><option value="">{t("appt.allDoctors")}</option>{doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>
        </div>
        <Button type="submit" variant="secondary">{t("common.search")}</Button>
      </form>
      {list.length === 0 ? <StateView kind="empty" /> : (
        <Table>
          <thead><tr><Th>{t("appt.time")}</Th><Th>{t("appt.patient")}</Th><Th>{t("appt.doctor")}</Th><Th>{t("common.status")}</Th><Th>{t("appt.source")}</Th><Th>{t("common.actions")}</Th></tr></thead>
          <tbody>
            {list.map((a) => (
              <tr key={a.id}>
                <Td className="whitespace-nowrap tabular-nums">{formatIstTime(a.startAt, locale)}</Td>
                <Td>{a.patientId ? <Link className="text-accent underline-offset-4 hover:underline" href={`/patients/${a.patientId}`}>{a.patientName}</Link> : "—"} <span className="font-mono text-sm text-muted-foreground">{a.patientUhid}</span></Td>
                <Td>{a.doctorName}</Td>
                <Td><Badge tone={tone(a.status)}>{t(`appt.status.${a.status}`)}</Badge></Td>
                <Td>{t(`appt.sources.${a.source}`)}</Td>
                <Td>{writable ? <AppointmentActions appt={{ id: a.id, version: a.version, status: a.status, doctorId: a.doctorId, isToday: a.businessDate === istDate() }} perms={{ update: ctx.permissions.has("appointment.update"), cancel: ctx.permissions.has("appointment.cancel"), checkIn: ctx.permissions.has("opd.token.create") }} /> : null}{canVideo && a.patientId && ["BOOKED", "CONFIRMED", "CHECKED_IN"].includes(a.status) ? <VideoButton appointmentId={a.id} /> : null}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </>
  );
}
