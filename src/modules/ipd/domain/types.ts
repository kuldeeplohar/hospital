import { addDays, istDate, istToUtc, type IsoDate } from "@/shared/dates";

export interface Stay { id: string; bedId: string; startAt: Date; endAt: Date | null; dailyChargePaise: number }
export interface BedDay { date: IsoDate; stayId: string; bedId: string; amountPaise: number }

/**
 * Bed charges by midnight census (assumption, see docs/hospital-workflow-questions.md):
 * each IST calendar day is charged to the bed the patient occupies at the
 * end of that day (23:59:59.999). A same-day admission and discharge is
 * charged one day on the first bed. Charges therefore follow the bed history
 * through transfers, and the daily job and the final bill always agree.
 */
export function bedDays(stays: Stay[], admittedAt: Date, until: Date, final: boolean): BedDay[] {
  const sorted = [...stays].sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
  const out: BedDay[] = [];
  const first = istDate(admittedAt);
  const last = istDate(until);
  for (let d = first; d < last; d = addDays(d, 1)) {
    const census = new Date(istToUtc(addDays(d, 1), 0).getTime() - 1);
    const stay = sorted.find((s) => s.startAt <= census && (s.endAt === null || s.endAt > census));
    if (stay) out.push({ date: d, stayId: stay.id, bedId: stay.bedId, amountPaise: stay.dailyChargePaise });
  }
  if (final && out.length === 0 && sorted[0]) {
    out.push({ date: first, stayId: sorted[0].id, bedId: sorted[0].bedId, amountPaise: sorted[0].dailyChargePaise });
  }
  return out;
}

export const DOSE_WINDOW_MINUTES = 60;

/** Scheduled instants for an order's daily times on a date. */
export function scheduleFor(date: IsoDate, times: string[]): Date[] {
  return times.map((t) => {
    const [h, m] = t.split(":").map(Number) as [number, number];
    return istToUtc(date, h * 60 + m);
  });
}

export function minutesOff(scheduledAt: Date, givenAt: Date): number {
  return Math.round((givenAt.getTime() - scheduledAt.getTime()) / 60_000);
}
