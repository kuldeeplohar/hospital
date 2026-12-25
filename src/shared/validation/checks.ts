import { ageOn, isIsoDate, istDate } from "@/shared/dates";
import { limits } from "@/shared/config/limits";
import { hindiDigitsToAscii } from "./normalize";

/** Pure check functions, shared by Zod schemas, imports and the WhatsApp bot. */

const NAME_RE = /^[\p{L}\p{M}\p{N} .'\u2019-]+$/u;

export function checkName(name: string): string | null {
  const length = [...name].length;
  if (length < limits.name.min) return "v.name.tooShort";
  if (length > limits.name.max) return "v.name.tooLong";
  if (!NAME_RE.test(name)) return "v.name.characters";
  if (!/\p{L}/u.test(name)) return "v.name.needsLetters";
  return null;
}

/** Normalises an Indian mobile to +91XXXXXXXXXX, or returns null if invalid. */
export function normalizeIndianMobile(input: string): string | null {
  let digits = hindiDigitsToAscii(input).replace(/[\s\-()]/g, "");
  if (digits.startsWith("+91")) digits = digits.slice(3);
  else if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  if (!/^[6-9]\d{9}$/.test(digits)) return null;
  return `+91${digits}`;
}

/** Other countries: only through the country selector (calling code + national number). */
export function normalizeInternational(callingCode: string, national: string): string | null {
  const cc = callingCode.replace(/^\+/, "");
  const nn = hindiDigitsToAscii(national).replace(/[\s\-()]/g, "").replace(/^0+/, "");
  if (!/^[1-9]\d{0,3}$/.test(cc) || !/^\d{4,14}$/.test(nn)) return null;
  const full = `+${cc}${nn}`;
  return /^\+[1-9]\d{7,14}$/.test(full) ? full : null;
}

export function checkDob(dob: string, today: string = istDate()): string | null {
  if (!isIsoDate(dob)) return "v.date.invalid";
  if (dob > today) return "v.dob.future";
  const age = ageOn(dob, today);
  if (age > limits.ageYears.max) return "v.dob.tooOld";
  return null;
}

export function checkPincode(pin: string): string | null {
  return /^[1-9]\d{5}$/.test(pin) ? null : "v.pincode.invalid";
}

const GSTIN_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

export function gstinCheckDigit(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const value = GSTIN_CHARS.indexOf(first14[i]!);
    if (value < 0) throw new RangeError("Invalid GSTIN character");
    const product = value * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return GSTIN_CHARS[(36 - (sum % 36)) % 36]!;
}

export function checkGstin(gstin: string): string | null {
  if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) return "v.gstin.format";
  const state = Number(gstin.slice(0, 2));
  if (state < 1 || state > 99) return "v.gstin.format";
  if (gstinCheckDigit(gstin.slice(0, 14)) !== gstin[14]) return "v.gstin.checkDigit";
  return null;
}

export function checkPan(pan: string): string | null {
  return /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan) ? null : "v.pan.invalid";
}

export function checkIfsc(ifsc: string): string | null {
  return /^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc) ? null : "v.ifsc.invalid";
}

export function checkAbha(abha: string): string | null {
  return /^\d{14}$/.test(abha.replace(/-/g, "")) ? null : "v.abha.invalid";
}

/** Small built-in list of very common passwords (lower-case). */
const COMMON_PASSWORDS = new Set([
  "123456789012", "1234567890123", "password1234", "password12345", "passwordpassword", "qwertyuiop12",
  "qwerty123456", "iloveyou1234", "admin1234567", "administrator", "welcome12345", "letmein12345",
  "111111111111", "000000000000", "abcdefghijkl", "abc123456789", "changeme1234", "doctor123456",
  "hospital1234", "clinic123456", "india1234567", "password@123", "Password@123".toLowerCase(),
  "123456789abc", "qwertyqwerty", "1q2w3e4r5t6y", "zaq12wsxcde3", "passw0rd1234", "p@ssw0rd1234",
  "monkey123456", "dragon123456", "football1234", "baseball1234", "sunshine1234", "princess1234",
  "superman1234", "trustno1trustno1", "asdfghjkl123", "987654321012", "aaaaaaaaaaaa",
]);

export function checkPassword(password: string): string | null {
  if (password.length < limits.password.min) return "v.password.tooShort";
  if (password.length > limits.password.max) return "v.password.tooLong";
  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) return "v.password.common";
  if (/^(.)\1+$/.test(password)) return "v.password.common";
  if (/^(0123456789|1234567890|abcdefghijklmnopqrstuvwxyz)/.test(lower) && new Set(lower).size < 8) return "v.password.common";
  return null;
}

export function checkEmail(email: string): string | null {
  if (email.length > 254) return "v.email.invalid";
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? null : "v.email.invalid";
}
