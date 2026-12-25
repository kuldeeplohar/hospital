import { describe, expect, it } from "vitest";
import { ALL_PERMISSIONS, DEFAULT_ROLES, MODULES, defaultModulesFor, dependents, effectiveModules, missingDependencies, moduleOfRoute } from "./registry";

describe("module registry", () => {
  it("has 24 numbered modules", () => {
    expect(MODULES.map((m) => m.number)).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
  });
  it("client type defaults match the product table", () => {
    const nums = (t: Parameters<typeof defaultModulesFor>[0]) => defaultModulesFor(t).map((k) => MODULES.find((m) => m.key === k)!.number).sort((a, b) => a - b);
    expect(nums("SMALL_CLINIC")).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 24]);
    expect(nums("LARGE_CLINIC")).toEqual([...Array.from({ length: 16 }, (_, i) => i + 1), 24]);
    expect(nums("HOSPITAL")).toEqual([...Array.from({ length: 22 }, (_, i) => i + 1), 24]);
  });
  it("module 23 is always opt-in", () => {
    for (const t of ["SMALL_CLINIC", "LARGE_CLINIC", "HOSPITAL"] as const) expect(defaultModulesFor(t)).not.toContain("extensions");
  });
  it("switches override defaults; always-on modules stay on", () => {
    const set = effectiveModules("SMALL_CLINIC", [{ moduleKey: "pharmacy", enabled: true }, { moduleKey: "auth", enabled: false }, { moduleKey: "bogus", enabled: true }]);
    expect(set.has("pharmacy")).toBe(true);
    expect(set.has("auth")).toBe(true);
    expect(set.has("bogus" as never)).toBe(false);
  });
  it("dependencies", () => {
    const small = effectiveModules("SMALL_CLINIC", []);
    expect(missingDependencies("nursing", small)).toEqual(["ipd"]);
    expect(dependents("patients", small)).toContain("appointments");
  });
  it("routes map to modules (longest prefix)", () => {
    expect(moduleOfRoute("/billing/cash-closing")).toBe("billing");
    expect(moduleOfRoute("/settings/website")).toBe("website");
    expect(moduleOfRoute("/settings")).toBe("platform");
  });
  it("reception cannot read clinical notes by default; owner has everything", () => {
    const reception = DEFAULT_ROLES.find((r) => r.key === "reception")!;
    expect(reception.permissions).not.toContain("patient.clinical.view");
    expect(reception.permissions).not.toContain("prescription.view");
    expect(DEFAULT_ROLES.find((r) => r.key === "owner")!.permissions.length).toBe(ALL_PERMISSIONS.length);
  });
});
