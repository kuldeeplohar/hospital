import { describe, expect, it } from "vitest";
import { z } from "zod";
import { f, zodFieldErrors } from "./fields";
import { checkGstin, normalizeIndianMobile } from "./checks";
import { hindiDigitsToAscii, normalizeText } from "./normalize";
import { addDays, istDate } from "@/shared/dates";

const ok = (schema: z.ZodType, v: unknown) => schema.safeParse(v).success;
const msg = (schema: z.ZodType, v: unknown) => {
  const r = schema.safeParse(v);
  return r.success ? null : r.error.issues[0]?.message;
};

describe("normalisation", () => {
  it("turns Hindi digits into ASCII and trims/normalises", () => {
    expect(hindiDigitsToAscii("९८७६५४३२१०")).toBe("9876543210");
    expect(normalizeText("  राम   कुमार \u0000 ")).toBe("राम कुमार");
    expect(normalizeText("e\u0301")).toBe("\u00e9"); // NFC
  });
});

describe("name", () => {
  const name = f.name();
  it("accepts Hindi, dots, hyphens and apostrophes", () => {
    expect(ok(name, "राम कुमार")).toBe(true);
    expect(ok(name, "Dr. A. O'Brien-Shah")).toBe(true);
    expect(ok(name, "श्रीमती सुनीता देवी")).toBe(true);
  });
  it("checks the 2..100 limits (just below, at, just above)", () => {
    expect(msg(name, "A")).toBe("v.name.tooShort");
    expect(ok(name, "Ab")).toBe(true);
    expect(ok(name, "a".repeat(100))).toBe(true);
    expect(msg(name, "a".repeat(101))).toBe("v.name.tooLong");
  });
  it("rejects only digits, emoji and script tags", () => {
    expect(msg(name, "12345")).toBe("v.name.needsLetters");
    expect(msg(name, "Ram 😀")).toBe("v.name.characters");
    expect(msg(name, "<script>alert(1)</script>")).toBe("v.name.characters");
  });
});

describe("mobile", () => {
  const mobile = f.mobile();
  it("accepts +91, 91, 0 prefixes and Hindi digits, stores +91XXXXXXXXXX", () => {
    for (const input of ["9876543210", "+91 98765 43210", "919876543210", "09876543210", "९८७६५४३२१०", "98765-43210"]) {
      expect(mobile.parse(input)).toBe("+919876543210");
    }
  });
  it("rejects numbers not starting 6-9 and wrong lengths", () => {
    expect(msg(mobile, "5876543210")).toBe("v.mobile.invalid");
    expect(msg(mobile, "987654321")).toBe("v.mobile.invalid"); // 9 digits
    expect(msg(mobile, "98765432101")).toBe("v.mobile.invalid"); // 11 digits, not 0-prefixed
    expect(normalizeIndianMobile("6000000000")).toBe("+916000000000");
  });
  it("optional mobile allows empty", () => {
    expect(f.optionalMobile().parse("")).toBeUndefined();
  });
});

describe("email, pincode, GSTIN, PAN, IFSC, ABHA", () => {
  it("lower-cases email", () => expect(f.email().parse("  Asha@Example.COM ")).toBe("asha@example.com"));
  it("rejects bad email", () => expect(msg(f.email(), "asha@")).toBe("v.email.invalid"));
  it("PIN code: 6 digits not starting with 0", () => {
    expect(ok(f.pincode(), "110001")).toBe(true);
    expect(msg(f.pincode(), "011001")).toBe("v.pincode.invalid");
    expect(msg(f.pincode(), "11000")).toBe("v.pincode.invalid");
    expect(msg(f.pincode(), "1100011")).toBe("v.pincode.invalid");
  });
  it("GSTIN checks format and check digit", () => {
    expect(checkGstin("27AAPFU0939F1ZV")).toBeNull();
    expect(checkGstin("27AAPFU0939F1ZW")).toBe("v.gstin.checkDigit");
    expect(checkGstin("27AAPFU0939F1Z")).toBe("v.gstin.format");
    expect(f.gstin().parse(" 27aapfu0939f1zv ")).toBe("27AAPFU0939F1ZV");
  });
  it("PAN and IFSC stored in capitals", () => {
    expect(f.pan().parse("abcde1234f")).toBe("ABCDE1234F");
    expect(msg(f.pan(), "ABCD1234F")).toBe("v.pan.invalid");
    expect(f.ifsc().parse("sbin0001234")).toBe("SBIN0001234");
    expect(msg(f.ifsc(), "SBIN1001234")).toBe("v.ifsc.invalid");
  });
  it("ABHA: 14 digits, optional", () => {
    expect(f.abha().parse("12-3456-7890-1234")).toBe("12345678901234");
    expect(msg(f.abha(), "1234567890123")).toBe("v.abha.invalid");
    expect(f.abha().parse("")).toBeUndefined();
  });
});

describe("date of birth", () => {
  const dob = f.dob();
  it("blocks future dates, allows today", () => {
    expect(ok(dob, istDate())).toBe(true);
    expect(msg(dob, addDays(istDate(), 1))).toBe("v.dob.future");
  });
  it("age 0..120 boundary", () => {
    const today = istDate();
    const y = Number(today.slice(0, 4));
    expect(ok(dob, `${y - 120}${today.slice(4)}`)).toBe(true);
    expect(msg(dob, `${y - 121}${today.slice(4)}`)).toBe("v.dob.tooOld");
  });
  it("29 February only in leap years", () => {
    expect(ok(dob, "2024-02-29")).toBe(true);
    expect(msg(dob, "2023-02-29")).toBe("v.date.invalid");
  });
});

describe("password", () => {
  const pw = f.password();
  it("12 characters minimum", () => {
    expect(msg(pw, "Abcdefgh123")).toBe("v.password.tooShort");
    expect(ok(pw, "Abcdefgh1234")).toBe(true);
  });
  it("blocks common passwords", () => {
    expect(msg(pw, "password1234")).toBe("v.password.common");
    expect(msg(pw, "aaaaaaaaaaaaaaa")).toBe("v.password.common");
  });
});

describe("notes and amounts", () => {
  it("notes keep text (rendered as plain text later) and enforce the limit", () => {
    const notes = f.notes(10);
    expect(notes.parse("<b>hi</b>")).toBe("<b>hi</b>");
    expect(ok(notes, "x".repeat(10))).toBe(true);
    expect(msg(notes, "x".repeat(11))).toBe("v.tooLong");
  });
  it("rupees to integer paise without floating point", () => {
    expect(f.rupees().parse("1,234.50")).toBe(123450);
    expect(f.rupees().parse("१००")).toBe(10000);
    expect(msg(f.rupees(), "12.345")).toBe("v.amount");
    expect(msg(f.rupees(), "-5")).toBe("v.amount");
  });
});

describe("strict objects", () => {
  it("rejects unknown fields like role, clientId, price, total, createdBy", () => {
    const schema = z.strictObject({ name: f.name() });
    const r = schema.safeParse({ name: "Asha", role: "owner", clientId: "x", total: 1 });
    expect(r.success).toBe(false);
    if (!r.success) expect(zodFieldErrors(r.error)._form).toContain("v.unknownField");
  });
});
