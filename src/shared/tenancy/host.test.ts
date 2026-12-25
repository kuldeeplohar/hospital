import { describe, expect, it } from "vitest";
import { classifyHostname } from "./host";

describe("host classification", () => {
  it("platform, admin and client hosts", () => {
    expect(classifyHostname("localhost:3000", "localhost:3000")).toEqual({ kind: "platform" });
    expect(classifyHostname("admin.localhost:3000", "localhost:3000")).toEqual({ kind: "admin" });
    expect(classifyHostname("Demo-Small.localhost:3000", "localhost:3000")).toEqual({ kind: "client", hostname: "demo-small.localhost" });
    expect(classifyHostname("clinic.example.in", "clinicsetu.in")).toEqual({ kind: "client", hostname: "clinic.example.in" });
    expect(classifyHostname(null, "clinicsetu.in")).toEqual({ kind: "platform" });
  });
});
