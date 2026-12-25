import Link from "next/link";
import { guardPage } from "@/shared/auth/page";
import { formatPaise } from "@/shared/money";
import { getT } from "@/shared/i18n/server";
import { Badge, PageHeader, Section, Table, Td, Th } from "@/shared/ui/display";
import { StateView } from "@/shared/ui/states";
import { DoctorForm, HolidayForm } from "./doctor-forms";

export default async function DoctorsPage() {
  const g = await guardPage({ permission: "schedule.view" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { t } = await getT();
  const [doctors, holidays, depts] = await Promise.all([ctx.services.schedule.listDoctors(), ctx.services.schedule.holidays(), ctx.services.repos.branches.departments()]);
  const canManage = ctx.permissions.has("doctor.manage") && ctx.tenant.access.mode !== "READ_ONLY";
  const canSchedule = ctx.permissions.has("schedule.manage") && ctx.tenant.access.mode !== "READ_ONLY";
  return (
    <>
      <PageHeader title={t("doctor.title")} />
      {doctors.length === 0 ? <StateView kind="empty" /> : (
        <Table>
          <thead><tr><Th>{t("common.name")}</Th><Th>{t("doctor.specialization")}</Th><Th>{t("doctor.room")}</Th><Th>{t("doctor.fee")}</Th><Th>{t("common.status")}</Th></tr></thead>
          <tbody>
            {doctors.map((d) => (
              <tr key={d.id}>
                <Td><Link className="font-medium text-accent underline-offset-4 hover:underline" href={`/doctors/${d.id}`}>{d.name}</Link></Td>
                <Td>{d.specialization ?? "—"}</Td>
                <Td>{d.room ?? "—"}</Td>
                <Td className="tabular-nums">{formatPaise(d.consultationFeePaise)}</Td>
                <Td><Badge tone={d.active ? "success" : "neutral"}>{d.active ? t("common.active") : t("common.inactive")}</Badge></Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {canManage ? <Section title={t("doctor.new")} className="mt-4"><DoctorForm departments={depts.map((d) => ({ id: d.id, name: d.name }))} /></Section> : null}
      <Section title={t("doctor.holidays")} className="mt-4">
        <ul className="mb-3 space-y-1 text-sm">{holidays.map((h) => <li key={h.id}><span className="tabular-nums">{h.date}</span> — {h.name}</li>)}</ul>
        {canSchedule ? <HolidayForm /> : null}
      </Section>
    </>
  );
}
