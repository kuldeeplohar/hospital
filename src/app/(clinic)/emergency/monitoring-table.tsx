import type { MonitoringRow } from "@/modules/emergency/repositories/emergency.repository";
import { formatIstDateTime } from "@/shared/dates";

const COLS = ["pulse", "systolic", "diastolic", "spo2", "respRate", "temperatureC", "gcs", "fio2", "ventMode", "intakeMl", "outputMl"] as const;

/** Monitoring chart as a table, newest first, with running intake/output balance. Server component. */
export function MonitoringTable({ rows, t, locale, emptyText }: { rows: MonitoringRow[]; t: (k: string) => string; locale: "en" | "hi"; emptyText: string }) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">{emptyText}</p>;
  const intake = rows.reduce((a, r) => a + (r.intakeMl ?? 0), 0);
  const output = rows.reduce((a, r) => a + (r.outputMl ?? 0), 0);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm">
        <thead>
          <tr className="text-left text-muted-foreground">
            <th className="py-1 pr-2">{t("er.mon.time")}</th>
            {COLS.map((c) => <th key={c} className="py-1 pr-2">{t(`er.mon.${c}`)}</th>)}
            <th className="py-1">{t("common.notes")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="py-1 pr-2 whitespace-nowrap">{formatIstDateTime(r.recordedAt, locale)}</td>
              {COLS.map((c) => <td key={c} className="py-1 pr-2">{r[c] ?? "—"}</td>)}
              <td className="py-1">{r.note ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-sm">{t("er.mon.balance")}: {intake} − {output} = <strong>{intake - output} ml</strong></p>
    </div>
  );
}
