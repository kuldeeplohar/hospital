import { guardPage } from "@/shared/auth/page";
import { formatDate, formatIstTime, isIsoDate, istDate } from "@/shared/dates";
import { getT } from "@/shared/i18n/server";
import { PrintButton } from "@/shared/ui/print-button";

/** Day's OPD list for printing in advance (in case the internet fails). */
export default async function PrintDayList({ searchParams }: { searchParams: Promise<{ date?: string; doctorId?: string }> }) {
  const g = await guardPage({ permission: "appointment.view" });
  if (!g.ok) return g.element;
  const { t, locale } = await getT();
  const sp = await searchParams;
  const date = sp.date && isIsoDate(sp.date) ? sp.date : istDate();
  const doctorId = sp.doctorId && /^[0-9a-f-]{36}$/i.test(sp.doctorId) ? sp.doctorId : undefined;
  const list = (await g.ctx.services.appointments.listDay({ businessDate: date, doctorId, branchId: g.ctx.actor.branchId })).filter((a) => !["CANCELLED", "EXPIRED"].includes(a.status));
  const byDoctor = new Map<string, typeof list>();
  for (const a of list) byDoctor.set(a.doctorName, [...(byDoctor.get(a.doctorName) ?? []), a]);
  return (
    <div className="bg-white text-black">
      <div className="no-print mb-4"><PrintButton label={t("common.print")} /></div>
      <h1 className="text-xl font-semibold">{g.ctx.tenant.client.name} — {t("appt.dayList")} — {formatDate(date, locale)}</h1>
      {[...byDoctor.entries()].map(([doctor, rows]) => (
        <section key={doctor} className="mt-4 break-inside-avoid">
          <h2 className="font-semibold">{doctor} ({rows.length})</h2>
          <table className="mt-1 w-full border-collapse text-sm">
            <thead><tr>{[t("appt.time"), t("patient.uhid"), t("appt.patient"), t("common.phone"), t("appt.reasonForVisit"), "✓"].map((h) => <th key={h} className="border border-black px-2 py-1 text-left">{h}</th>)}</tr></thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id}>
                  <td className="border border-black px-2 py-1">{formatIstTime(a.startAt, locale)}</td>
                  <td className="border border-black px-2 py-1 font-mono">{a.patientUhid}</td>
                  <td className="border border-black px-2 py-1">{a.patientName}</td>
                  <td className="border border-black px-2 py-1">{a.patientPhone}</td>
                  <td className="border border-black px-2 py-1">{a.reason}</td>
                  <td className="w-10 border border-black px-2 py-1" />
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}
