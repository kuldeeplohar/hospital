import { istToUtc, weekdayOf, type IsoDate } from "@/shared/dates";

export interface Doctor {
  id: string;
  branchId: string;
  staffId: string | null;
  departmentId: string | null;
  name: string;
  qualification: string | null;
  specialization: string | null;
  registrationNo: string | null;
  room: string | null;
  bio: string | null;
  photoKey: string | null;
  consultationFeePaise: number;
  followUpFeePaise: number;
  defaultSlotMinutes: number;
  bookingWindowDays: number;
  showOnWebsite: boolean;
  active: boolean;
  version: number;
}

export interface Break {
  start: number; // minute of day
  end: number;
}

export interface Shift {
  id: string;
  doctorId: string;
  weekday: number; // 0 Sunday .. 6 Saturday
  startMinute: number;
  endMinute: number;
  slotMinutes: number;
  breaks: Break[];
  active: boolean;
}

export interface Leave {
  id: string;
  doctorId: string;
  startDate: IsoDate;
  endDate: IsoDate;
  reason: string | null;
}

export interface Holiday {
  id: string;
  date: IsoDate;
  name: string;
}

export interface Slot {
  startAt: Date;
  endAt: Date;
  available: boolean;
}

/** Shift rule checks (Block level). Returns a translation key or null. */
export function checkShift(s: { startMinute: number; endMinute: number; slotMinutes: number; breaks: Break[] }): { field: string; message: string } | null {
  if (s.endMinute <= s.startMinute) return { field: "end", message: "v.schedule.endBeforeStart" };
  if (s.slotMinutes < 5 || s.slotMinutes > 120) return { field: "slotMinutes", message: "v.schedule.slotRange" };
  const sorted = [...s.breaks].sort((a, b) => a.start - b.start);
  for (let i = 0; i < sorted.length; i++) {
    const b = sorted[i]!;
    if (b.end <= b.start) return { field: "breaks", message: "v.schedule.breakOrder" };
    if (b.start < s.startMinute || b.end > s.endMinute) return { field: "breaks", message: "v.schedule.breakOutside" };
    const next = sorted[i + 1];
    if (next && next.start < b.end) return { field: "breaks", message: "v.schedule.breakOverlap" };
  }
  return null;
}

export function shiftsOverlap(a: { weekday: number; startMinute: number; endMinute: number }, b: { weekday: number; startMinute: number; endMinute: number }): boolean {
  return a.weekday === b.weekday && a.startMinute < b.endMinute && b.startMinute < a.endMinute;
}

export function isOnLeave(date: IsoDate, leaves: Pick<Leave, "startDate" | "endDate">[]): boolean {
  return leaves.some((l) => l.startDate <= date && date <= l.endDate);
}

/**
 * Generates the bookable slots of one doctor on one IST date. A slot is
 * available when it lies inside a shift, outside breaks, is in the future,
 * the doctor is not on leave, it is not a holiday, and it is not taken.
 */
export function generateSlots(input: {
  date: IsoDate;
  shifts: Shift[];
  leaves: Pick<Leave, "startDate" | "endDate">[];
  holidays: Pick<Holiday, "date">[];
  taken: { startAt: Date; endAt: Date }[];
  now: Date;
}): Slot[] {
  const { date, shifts, leaves, holidays, taken, now } = input;
  if (isOnLeave(date, leaves) || holidays.some((h) => h.date === date)) return [];
  const weekday = weekdayOf(date);
  const out: Slot[] = [];
  for (const s of shifts.filter((x) => x.active && x.weekday === weekday).sort((a, b) => a.startMinute - b.startMinute)) {
    for (let m = s.startMinute; m + s.slotMinutes <= s.endMinute; m += s.slotMinutes) {
      const end = m + s.slotMinutes;
      if (s.breaks.some((b) => m < b.end && b.start < end)) continue;
      const startAt = istToUtc(date, m);
      const endAt = istToUtc(date, end);
      const clash = taken.some((t) => t.startAt < endAt && startAt < t.endAt);
      out.push({ startAt, endAt, available: !clash && startAt > now });
    }
  }
  return out;
}

/** Is [startAt, endAt) exactly one slot of the schedule on that date? */
export function isScheduledSlot(date: IsoDate, startAt: Date, endAt: Date, shifts: Shift[]): boolean {
  const slots = generateSlots({ date, shifts, leaves: [], holidays: [], taken: [], now: new Date(0) });
  return slots.some((s) => s.startAt.getTime() === startAt.getTime() && s.endAt.getTime() === endAt.getTime());
}
