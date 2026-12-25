import { describe, expect, it } from "vitest";
import { accessModeFor } from "./types";

describe("plan expiry", () => {
  const c = { status: "ACTIVE" as const, renewalDate: "2026-01-31", noticeDays: 15 };
  it("full access up to the renewal date", () => expect(accessModeFor(c, "2026-01-31").mode).toBe("FULL"));
  it("notice period after expiry", () => {
    const a = accessModeFor(c, "2026-02-01");
    expect(a.mode).toBe("NOTICE");
    expect(a.daysLeft).toBe(15);
    expect(accessModeFor(c, "2026-02-15").mode).toBe("NOTICE");
  });
  it("read-only after the notice period, never locked", () => expect(accessModeFor(c, "2026-02-16").mode).toBe("READ_ONLY"));
  it("suspended means read-only", () => expect(accessModeFor({ ...c, status: "SUSPENDED" }, "2026-01-01").mode).toBe("READ_ONLY"));
});
