import { describe, expect, it } from "vitest";
import { allocate, computeLine, divRound, formatPaise, rupeesToPaise, taxOn } from "./money";

describe("money", () => {
  it("parses rupees into paise", () => {
    expect(rupeesToPaise("0.01")).toBe(1);
    expect(rupeesToPaise("₹1,00,000.5")).toBe(10000050);
    expect(() => rupeesToPaise("1.234")).toThrow();
  });
  it("formats with Indian grouping", () => {
    expect(formatPaise(123456789)).toBe("₹12,34,567.89");
    expect(formatPaise(5)).toBe("₹0.05");
    expect(formatPaise(-100000)).toBe("-₹1,000.00");
  });
  it("rounds half away from zero with integers only", () => {
    expect(divRound(5, 2)).toBe(3);
    expect(divRound(-5, 2)).toBe(-3);
    expect(divRound(4, 3)).toBe(1);
  });
  it("tax at basis points", () => {
    expect(taxOn(10000, 1800)).toBe(1800);
    expect(taxOn(999, 500)).toBe(50); // 49.95 -> 50
    expect(() => taxOn(100, 10001)).toThrow();
  });
  it("allocates exactly", () => {
    const parts = allocate(100, [1, 1, 1]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(100);
    expect(parts).toEqual([34, 33, 33]);
  });
  it("computes a GST line intra- and inter-state; totals always add up", () => {
    const intra = computeLine({ quantity: 3, unitPricePaise: 3333, discountPaise: 99, taxRateBp: 1200, interState: false });
    expect(intra.taxableValuePaise).toBe(9900);
    expect(intra.cgstPaise + intra.sgstPaise).toBe(1188);
    expect(intra.totalPaise).toBe(intra.taxableValuePaise + intra.cgstPaise + intra.sgstPaise);
    const inter = computeLine({ quantity: 1, unitPricePaise: 1001, discountPaise: 0, taxRateBp: 1800, interState: true });
    expect(inter.igstPaise).toBe(180);
    expect(inter.cgstPaise).toBe(0);
  });
  it("blocks quantity 0 and discount above the line", () => {
    expect(() => computeLine({ quantity: 0, unitPricePaise: 1, discountPaise: 0, taxRateBp: 0, interState: false })).toThrow();
    expect(() => computeLine({ quantity: 1, unitPricePaise: 100, discountPaise: 101, taxRateBp: 0, interState: false })).toThrow();
  });
});
