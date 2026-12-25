import { describe, expect, it } from "vitest";
import { addDays, ageOn, istDate, istMinuteOfDay, istToUtc, weekdayOf } from "./dates";

describe("IST dates", () => {
  it("midnight in India is 18:30 UTC the day before", () => {
    expect(istDate(new Date("2026-03-01T18:29:59.999Z"))).toBe("2026-03-01");
    expect(istDate(new Date("2026-03-01T18:30:00.000Z"))).toBe("2026-03-02");
    expect(istToUtc("2026-03-02", 0).toISOString()).toBe("2026-03-01T18:30:00.000Z");
    expect(istMinuteOfDay(new Date("2026-03-01T18:30:00.000Z"))).toBe(0);
  });
  it("29 February birthdays", () => {
    expect(ageOn("2024-02-29", "2025-02-28")).toBe(0);
    expect(ageOn("2024-02-29", "2025-03-01")).toBe(1);
    expect(ageOn("2024-02-29", "2028-02-29")).toBe(4);
  });
  it("weekday and day arithmetic across leap day", () => {
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
    expect(weekdayOf("2026-12-25")).toBe(5);
  });
});
