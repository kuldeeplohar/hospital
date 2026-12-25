import { describe, expect, it } from "vitest";
import { nextServiceOn, serviceStatus } from "./types";

describe("equipment service dates", () => {
  it("computes the next date and the status window", () => {
    expect(nextServiceOn("2026-01-31" as never, 30)).toBe("2026-03-02");
    expect(serviceStatus("2026-03-20" as never, "2026-03-01" as never)).toBe("OK");
    expect(serviceStatus("2026-03-08" as never, "2026-03-01" as never)).toBe("SERVICE_DUE");
    expect(serviceStatus("2026-03-01" as never, "2026-03-01" as never)).toBe("SERVICE_DUE");
    expect(serviceStatus("2026-02-28" as never, "2026-03-01" as never)).toBe("OVERDUE");
  });
});
