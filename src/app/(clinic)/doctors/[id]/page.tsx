import { notFound } from "next/navigation";
import { guardPage } from "@/shared/auth/page";
import { addDays, istDate, minutesToHHMM } from "@/shared/dates";
import { NotFoundError } from "@/shared/errors";
import { getT } from "@/shared/i18n/server";
import { PageHeader, Section, Table, Td, Th } from "@/shared/ui/display";
import { CancelLeave, DoctorForm, LeaveForm, RemoveShift, ShiftForm } from "../doctor-forms";

export default async function DoctorPage({ params }: { params: Promise<{ id: string }> }) {
  const g = await guardPage({ permission: "schedule.view" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { t, locale } = await getT();
  let doctor;
  try {
    doctor = await ctx.services.schedule.getDoctor(id);
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
  const [shifts, leaves, depts] = await Promise.all([ctx.services.schedule.shifts(id), ctx.services.schedule.leaves(id), ctx.services.repos.branches.departments()]);
  const affected = leaves.length ? await ctx.services.appointments.affectedByLeave(id, istDate(), addDays(istDate(), 365)) : [];
  const affectedOnLeave = affected.filter((a) => leaves.some((l) => istDate(a.startAt) >= l.startDate && istDate(a.startAt) <= l.endDate));
  const affectedPatients = await ctx.services.repos.patients.findManyByIds(affectedOnLeave.map((a) => a.patientId).filter((x): x is string => !!x));
  const canManage = ctx.permissions.has("doctor.manage") && ctx.tenant.access.mode !== "READ_ONLY";
  const canSchedule = ctx.permissions.has("schedule.manage") && ctx.tenant.access.mode !== "READ_ONLY";
  const writable = ctx.tenant.access.mode !== "READ_ONLY";
  return (
    <>
      <PageHeader title={doctor.name} description={[doctor.qualification, doctor.specialization, doctor.room ? `${t("doctor.room")} ${doctor.room}` : null].filter(Boolean).join(" · ")} />
      <Section title={t("doctor.shifts")}>
        {shifts.length === 0 ? <p className="mb-3 text-muted-foreground">{t("doctor.noShifts")}</p> : (
          <Table className="mb-3">
            <thead><tr><Th>{t("doctor.weekday")}</Th><Th>{t("doctor.start")}</Th><Th>{t("doctor.end")}</Th><Th>{t("doctor.slotMinutes")}</Th><Th>{t("doctor.breaks")}</Th>{canSchedule ? <Th /> : null}</tr></thead>
            <tbody>
              {shifts.map((s) => (
                <tr key={s.id}>
                  <Td>{t(`doctor.days.${s.weekday}`)}</Td><Td className="tabular-nums">{minutesToHHMM(s.startMinute)}</Td><Td className="tabular-nums">{minutesToHHMM(s.endMinute)}</Td>
                  <Td>{s.slotMinutes}</Td><Td className="tabular-nums">{s.breaks.map((b) => `${minutesToHHMM(b.start)}–${minutesToHHMM(b.end)}`).join(", ") || "—"}</Td>
                  {canSchedule ? <Td><RemoveShift shiftId={s.id} /></Td> : null}
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        {canSchedule ? <div className="mt-3"><ShiftForm doctorId={doctor.id} defaultSlot={doctor.defaultSlotMinutes} /></div> : null}
      </Section>
      <Section title={t("doctor.leaves")} className="mt-4">
        <ul className="mb-3 space-y-1 text-sm">
          {leaves.map((l) => <li key={l.id} className="flex items-center gap-2"><span className="tabular-nums">{l.startDate} → {l.endDate}</span> {l.reason ? `— ${l.reason}` : ""} {canSchedule ? <CancelLeave leaveId={l.id} doctorId={doctor.id} /> : null}</li>)}
        </ul>
        {affectedOnLeave.length ? (
          <div className="mb-3 rounded-md border border-warning/40 bg-warning-soft p-3">
            <p className="font-semibold text-warning">{t("doctor.affected")}</p>
            <ul className="text-sm">
              {affectedOnLeave.map((a) => {
                const p = affectedPatients.find((x) => x.id === a.patientId);
                return <li key={a.id}>{new Intl.DateTimeFormat(locale === "hi" ? "hi-IN" : "en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }).format(a.startAt)} — {p?.name ?? "—"} ({p?.phone ?? "—"})</li>;
              })}
            </ul>
          </div>
        ) : null}
        {canSchedule && writable ? <LeaveForm doctorId={doctor.id} /> : null}
      </Section>
      {canManage ? <Section title={t("common.edit")} className="mt-4"><DoctorForm doctor={doctor} departments={depts.map((d) => ({ id: d.id, name: d.name }))} /></Section> : null}
    </>
  );
}
