import { guardPage } from "@/shared/auth/page";
import { formatIstTime, istDate } from "@/shared/dates";
import { formatPaise } from "@/shared/money";
import { getT } from "@/shared/i18n/server";
import { Badge, PageHeader, Section, Table, Td, Th } from "@/shared/ui/display";
import { AttendanceButtons, CommissionTools, PaySalary, SalaryTools } from "./hr-client";

export default async function HrPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const g = await guardPage({ permission: "hr.view" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { t, locale } = await getT();
  const sp = await searchParams;
  const month = sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : istDate().slice(0, 7);
  const [staff, runs, commissions, doctors, rules] = await Promise.all([
    ctx.services.staff.list({ limit: 200 }), ctx.services.hr.salaryRuns(month), ctx.services.hr.commissions(month), ctx.services.schedule.listDoctors(), ctx.services.hr.commissionRules(),
  ]);
  const today = istDate();
  const attendance = await Promise.all(staff.items.map((s) => ctx.services.repos.hr.attendance(s.id, today)));
  const can = (p: string) => ctx.permissions.has(p) && ctx.tenant.access.mode !== "READ_ONLY";
  return (
    <>
      <PageHeader title={t("menu.hr")} />
      <Section title={t("hr.attendanceToday")} className="mb-4">
        <Table>
          <thead><tr><Th>{t("common.name")}</Th><Th>{t("hr.in")}</Th><Th>{t("hr.out")}</Th><Th /></tr></thead>
          <tbody>
            {staff.items.filter((s) => s.active).map((s, i) => (
              <tr key={s.id}>
                <Td>{s.name}</Td>
                <Td>{attendance[i]?.checkIn ? formatIstTime(attendance[i]!.checkIn!, locale) : "—"}</Td>
                <Td>{attendance[i]?.checkOut ? formatIstTime(attendance[i]!.checkOut!, locale) : "—"}</Td>
                <Td>{can("hr.attendance") ? <AttendanceButtons staffId={s.id} /> : null}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Section>
      {can("hr.salary") ? (
        <Section title={`${t("hr.salary")} — ${month}`} className="mb-4">
          <SalaryTools month={month} staff={staff.items.map((s) => ({ id: s.id, name: s.name }))} />
          <ul className="mt-3 divide-y divide-border text-sm">
            {runs.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-1">
                <span>{staff.items.find((s) => s.id === r.staffId)?.name} · {t("hr.present")} {r.daysPresent} · {formatPaise(r.grossPaise)} − {formatPaise(r.deductionsPaise)} = <strong>{formatPaise(r.netPaise)}</strong></span>
                {r.status === "PAID" ? <Badge tone="success">{t("bill.paid")}</Badge> : <PaySalary runId={r.id} />}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      {can("hr.commission") ? (
        <Section title={`${t("hr.commission")} — ${month}`}>
          <CommissionTools month={month} doctors={doctors.map((d) => ({ id: d.id, name: d.name }))} rules={rules.map((r) => ({ ...r, doctorName: doctors.find((d) => d.id === r.doctorId)?.name ?? "" }))} />
          <Table className="mt-3">
            <thead><tr><Th>{t("appt.doctor")}</Th><Th>{t("hr.source")}</Th><Th className="text-right">{t("hr.base")}</Th><Th className="text-right">%</Th><Th className="text-right">{t("common.amount")}</Th><Th>{t("common.status")}</Th></tr></thead>
            <tbody>
              {commissions.map((c) => (
                <tr key={c.id}><Td>{doctors.find((d) => d.id === c.doctorId)?.name}</Td><Td className="text-sm">{c.invoiceNumber} · {c.chargeDescription}</Td><Td className="text-right tabular-nums">{formatPaise(c.basePaise)}</Td><Td className="text-right">{c.percentBp / 100}</Td><Td className="text-right tabular-nums">{formatPaise(c.amountPaise)}</Td><Td>{c.status}</Td></tr>
              ))}
            </tbody>
          </Table>
        </Section>
      ) : null}
    </>
  );
}
