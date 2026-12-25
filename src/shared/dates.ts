/**
 * Timestamps are stored in UTC and shown in Asia/Kolkata. India has a fixed
 * +05:30 offset with no daylight saving, so conversions are exact arithmetic.
 * Business days and dates of birth are plain dates ("YYYY-MM-DD").
 */
export const IST_OFFSET_MINUTES = 330;
export const TIME_ZONE = "Asia/Kolkata";
const MS_PER_MIN = 60_000;
const MS_PER_DAY = 86_400_000;

export type IsoDate = string; // YYYY-MM-DD

export function isIsoDate(value: string): value is IsoDate {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** The IST calendar date of an instant. */
export function istDate(instant: Date = new Date()): IsoDate {
  const shifted = new Date(instant.getTime() + IST_OFFSET_MINUTES * MS_PER_MIN);
  return shifted.toISOString().slice(0, 10);
}

/** Minutes since IST midnight of an instant. */
export function istMinuteOfDay(instant: Date): number {
  const shifted = new Date(instant.getTime() + IST_OFFSET_MINUTES * MS_PER_MIN);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}

/** The UTC instant for an IST date + minute of day. */
export function istToUtc(date: IsoDate, minuteOfDay: number): Date {
  if (!isIsoDate(date)) throw new RangeError("Invalid date");
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d) + (minuteOfDay - IST_OFFSET_MINUTES) * MS_PER_MIN);
}

/** 0 = Sunday ... 6 = Saturday, for an IST date. */
export function weekdayOf(date: IsoDate): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function addDays(date: IsoDate, days: number): IsoDate {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d) + days * MS_PER_DAY).toISOString().slice(0, 10);
}

export function diffDays(from: IsoDate, to: IsoDate): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.round((b - a) / MS_PER_DAY);
}

/** A DB `date` column value (JS Date at UTC midnight) from an IsoDate, and back. */
export function dateToDb(date: IsoDate): Date {
  return new Date(`${date}T00:00:00.000Z`);
}
export function dbToDate(value: Date): IsoDate {
  return value.toISOString().slice(0, 10);
}

/** Age in completed years on a given date. Handles 29 February birthdays. */
export function ageOn(dob: IsoDate, on: IsoDate = istDate()): number {
  const [by, bm, bd] = dob.split("-").map(Number) as [number, number, number];
  const [y, m, d] = on.split("-").map(Number) as [number, number, number];
  let age = y - by;
  if (m < bm || (m === bm && d < bd)) age--;
  return age;
}

/** Approximate date of birth for an estimated age (1 July of the birth year). */
export function dobFromAge(years: number, on: IsoDate = istDate()): IsoDate {
  const y = Number(on.slice(0, 4)) - years;
  return `${String(y).padStart(4, "0")}-07-01`;
}

export function minutesToHHMM(minute: number): string {
  const h = Math.floor(minute / 60);
  const m = minute % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function hhmmToMinutes(value: string): number {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!m) throw new RangeError("Invalid time");
  return Number(m[1]) * 60 + Number(m[2]);
}

export function formatIstDateTime(instant: Date, locale: "en" | "hi" = "en"): string {
  return new Intl.DateTimeFormat(locale === "hi" ? "hi-IN" : "en-IN", {
    timeZone: TIME_ZONE, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true,
  }).format(instant);
}

export function formatIstTime(instant: Date, locale: "en" | "hi" = "en"): string {
  return new Intl.DateTimeFormat(locale === "hi" ? "hi-IN" : "en-IN", {
    timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", hour12: true,
  }).format(instant);
}

export function formatDate(date: IsoDate, locale: "en" | "hi" = "en"): string {
  return new Intl.DateTimeFormat(locale === "hi" ? "hi-IN" : "en-IN", {
    timeZone: "UTC", day: "2-digit", month: "short", year: "numeric",
  }).format(dateToDb(date));
}

/** The current instant. Server components read the clock once per request through this helper. */
export function currentInstant(): Date {
  return new Date();
}
