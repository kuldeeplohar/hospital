import { describe, expect, it } from "vitest";
import { insurerExpected, missingDocuments, policyCovers, splitDue } from "./types";

describe("insurance money rules", () => {
  it("insurer expectation follows status and settlement", () => {
    expect(insurerExpected({ status: "SUBMITTED", claimedPaise: 50000, approvedPaise: null, settledPaise: 0, tdsPaise: 0 })).toBe(50000);
    expect(insurerExpected({ status: "APPROVED", claimedPaise: 50000, approvedPaise: 40000, settledPaise: 0, tdsPaise: 0 })).toBe(40000);
    expect(insurerExpected({ status: "APPROVED", claimedPaise: 50000, approvedPaise: 40000, settledPaise: 30000, tdsPaise: 1000 })).toBe(9000);
    expect(insurerExpected({ status: "SETTLED", claimedPaise: 50000, approvedPaise: 40000, settledPaise: 36000, tdsPaise: 0 })).toBe(0);
    expect(insurerExpected({ status: "REJECTED", claimedPaise: 50000, approvedPaise: null, settledPaise: 0, tdsPaise: 0 })).toBe(0);
  });
  it("split never gives the insurer more than the due", () => {
    expect(splitDue(100000, 40000)).toEqual({ insurer: 40000, patient: 60000 });
    expect(splitDue(30000, 40000)).toEqual({ insurer: 30000, patient: 0 });
    expect(splitDue(0, 40000)).toEqual({ insurer: 0, patient: 0 });
  });
  it("policy validity is inclusive", () => {
    const p = { validFrom: "2026-01-01" as never, validTo: "2026-12-31" as never, active: true };
    expect(policyCovers(p, "2026-12-31" as never)).toBe(true);
    expect(policyCovers(p, "2027-01-01" as never)).toBe(false);
    expect(policyCovers({ ...p, active: false }, "2026-06-01" as never)).toBe(false);
  });
  it("required documents include the final bill, and the discharge summary for admissions", () => {
    expect(missingDocuments(["POLICY_COPY", "ID_PROOF"], ["POLICY_COPY"], { finalBill: true, dischargeSummary: false })).toEqual(["ID_PROOF", "DISCHARGE_SUMMARY"]);
    expect(missingDocuments(["POLICY_COPY"], ["POLICY_COPY"], { finalBill: true, dischargeSummary: null })).toEqual([]);
    expect(missingDocuments([], [], { finalBill: false, dischargeSummary: null })).toEqual(["FINAL_BILL"]);
  });
});
