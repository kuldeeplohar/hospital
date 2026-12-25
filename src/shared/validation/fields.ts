import { z } from "zod";
import { limits } from "@/shared/config/limits";
import { isIsoDate, istDate } from "@/shared/dates";
import { normalizeUnknown } from "./normalize";
import {
  checkAbha, checkDob, checkEmail, checkGstin, checkIfsc, checkName, checkPan, checkPassword, checkPincode,
  normalizeIndianMobile,
} from "./checks";

/**
 * Zod field builders shared by browser and server. Every string is trimmed,
 * NFC-normalised and has Hindi digits converted before it is checked.
 * Error messages are translation keys ("v.*").
 */

const pre = (schema: z.ZodType, multiline = false) => z.preprocess((v) => normalizeUnknown(v, { multiline }), schema);
const emptyToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

function refineWith(check: (v: string) => string | null) {
  return (value: string, ctx: z.RefinementCtx) => {
    const problem = check(value);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  };
}

export const f = {
  text: (max: number = limits.shortText.max) =>
    pre(z.string({ error: "v.required" }).min(1, "v.required").max(max, "v.tooLong")) as unknown as z.ZodString,
  optionalText: (max: number = limits.shortText.max) =>
    z.preprocess(emptyToUndefined, pre(z.string().max(max, "v.tooLong")).optional()) as unknown as z.ZodOptional<z.ZodString>,
  notes: (max: number = limits.notes.max) =>
    z.preprocess(emptyToUndefined, pre(z.string().max(max, "v.tooLong"), true).optional()) as unknown as z.ZodOptional<z.ZodString>,
  name: () =>
    pre(z.string({ error: "v.required" }).min(1, "v.required").superRefine(refineWith(checkName))) as unknown as z.ZodString,
  mobile: () =>
    z.preprocess(
      (v) => (typeof v === "string" ? (normalizeIndianMobile(v) ?? `invalid:${v}`) : v),
      z.string({ error: "v.required" }).regex(/^\+91[6-9]\d{9}$/, "v.mobile.invalid"),
    ) as unknown as z.ZodString,
  optionalMobile: () =>
    z.preprocess(
      (v) => {
        const e = emptyToUndefined(v);
        return typeof e === "string" ? (normalizeIndianMobile(e) ?? `invalid:${e}`) : e;
      },
      z.string().regex(/^\+91[6-9]\d{9}$/, "v.mobile.invalid").optional(),
    ) as unknown as z.ZodOptional<z.ZodString>,
  /** E.164 phone from the country selector (already combined). */
  e164: () => z.string().regex(/^\+[1-9]\d{7,14}$/, "v.mobile.invalid"),
  optionalEmail: () =>
    z.preprocess(
      (v) => {
        const e = emptyToUndefined(v);
        return typeof e === "string" ? normalizeUnknown(e) : e;
      },
      z.string().transform((s) => s.toLowerCase()).superRefine(refineWith(checkEmail)).optional(),
    ) as unknown as z.ZodOptional<z.ZodString>,
  email: () =>
    pre(z.string({ error: "v.required" }).min(1, "v.required").transform((s) => s.toLowerCase()).superRefine(refineWith(checkEmail))) as unknown as z.ZodString,
  isoDate: () => pre(z.string({ error: "v.required" }).refine(isIsoDate, "v.date.invalid")) as unknown as z.ZodString,
  optionalIsoDate: () =>
    z.preprocess(emptyToUndefined, pre(z.string().refine(isIsoDate, "v.date.invalid")).optional()) as unknown as z.ZodOptional<z.ZodString>,
  dob: () =>
    z.preprocess(emptyToUndefined, pre(z.string().superRefine(refineWith((v) => checkDob(v)))).optional()) as unknown as z.ZodOptional<z.ZodString>,
  futureOrTodayDate: () =>
    pre(z.string().refine(isIsoDate, "v.date.invalid").refine((d) => d >= istDate(), "v.date.past")) as unknown as z.ZodString,
  gender: () => z.enum(["MALE", "FEMALE", "OTHER", "NOT_STATED"], { error: "v.gender.invalid" }),
  pincode: () =>
    z.preprocess(emptyToUndefined, pre(z.string().superRefine(refineWith(checkPincode))).optional()) as unknown as z.ZodOptional<z.ZodString>,
  gstin: () =>
    z.preprocess(
      (v) => (typeof emptyToUndefined(v) === "string" ? String(normalizeUnknown(v)).toUpperCase() : emptyToUndefined(v)),
      z.string().superRefine(refineWith(checkGstin)).optional(),
    ) as unknown as z.ZodOptional<z.ZodString>,
  pan: () =>
    z.preprocess(
      (v) => (typeof emptyToUndefined(v) === "string" ? String(normalizeUnknown(v)).toUpperCase() : emptyToUndefined(v)),
      z.string().superRefine(refineWith(checkPan)).optional(),
    ) as unknown as z.ZodOptional<z.ZodString>,
  ifsc: () =>
    z.preprocess(
      (v) => (typeof emptyToUndefined(v) === "string" ? String(normalizeUnknown(v)).toUpperCase() : emptyToUndefined(v)),
      z.string().superRefine(refineWith(checkIfsc)).optional(),
    ) as unknown as z.ZodOptional<z.ZodString>,
  abha: () =>
    z.preprocess(
      (v) => (typeof emptyToUndefined(v) === "string" ? String(normalizeUnknown(v)).replace(/-/g, "") : emptyToUndefined(v)),
      z.string().superRefine(refineWith(checkAbha)).optional(),
    ) as unknown as z.ZodOptional<z.ZodString>,
  password: () => z.string({ error: "v.required" }).superRefine(refineWith(checkPassword)),
  uuid: () => z.uuid({ error: "v.invalidId" }),
  optionalUuid: () => z.preprocess(emptyToUndefined, z.uuid({ error: "v.invalidId" }).optional()) as unknown as z.ZodOptional<z.ZodUUID>,
  int: (min: number, max: number) =>
    z.preprocess(
      (v) => (typeof v === "string" ? (v.trim() === "" ? undefined : Number(normalizeUnknown(v))) : v),
      z.number({ error: "v.number" }).int("v.integer").min(min, "v.min").max(max, "v.max"),
    ) as unknown as z.ZodNumber,
  optionalInt: (min: number, max: number) =>
    z.preprocess(
      (v) => (typeof v === "string" ? (v.trim() === "" ? undefined : Number(normalizeUnknown(v))) : v === null ? undefined : v),
      z.number({ error: "v.number" }).int("v.integer").min(min, "v.min").max(max, "v.max").optional(),
    ) as unknown as z.ZodOptional<z.ZodNumber>,
  optionalDecimal: (min: number, max: number, places = 1) =>
    z.preprocess(
      (v) => (typeof v === "string" ? (v.trim() === "" ? undefined : Number(normalizeUnknown(v))) : v === null ? undefined : v),
      z
        .number({ error: "v.number" })
        .min(min, "v.min")
        .max(max, "v.max")
        .refine((n) => Math.round(n * 10 ** places) === n * 10 ** places || Math.abs(Math.round(n * 10 ** places) - n * 10 ** places) < 1e-9, "v.decimalPlaces")
        .optional(),
    ) as unknown as z.ZodOptional<z.ZodNumber>,
  /** Rupee input ("1,234.50") converted to integer paise. */
  rupees: (opts: { min?: number; max?: number } = {}) =>
    z.preprocess(
      (v) => {
        if (typeof v === "number") return Number.isFinite(v) ? Math.round(v * 100) : v;
        if (typeof v !== "string") return v;
        const s = String(normalizeUnknown(v)).replace(/[,₹\s]/g, "");
        const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(s);
        if (!m) return Number.NaN;
        return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0") || "0");
      },
      z
        .number({ error: "v.amount" })
        .int("v.amount")
        .min(opts.min ?? 0, "v.amountMin")
        .max(opts.max ?? limits.billing.maxAmountPaise, "v.amountMax"),
    ) as unknown as z.ZodNumber,
  paise: (min = 0, max: number = limits.billing.maxAmountPaise) =>
    z.number({ error: "v.amount" }).int("v.amount").min(min, "v.amountMin").max(max, "v.amountMax"),
  idempotencyKey: () => z.string().regex(/^[A-Za-z0-9_-]{16,80}$/, "v.idempotencyKey"),
  acknowledgedWarnings: () =>
    z
      .array(z.strictObject({ code: z.string().max(80), reason: pre(z.string().min(3, "v.reason.required").max(500, "v.tooLong")) as unknown as z.ZodString }))
      .max(20)
      .default([]),
  reason: () => pre(z.string({ error: "v.reason.required" }).min(3, "v.reason.required").max(500, "v.tooLong")) as unknown as z.ZodString,
  timeHHMM: () => z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "v.time.invalid"),
  cursor: () => z.string().max(200).optional(),
  pageSize: () => z.coerce.number().int().min(1).max(limits.list.maxPageSize).default(limits.list.defaultPageSize),
};

/** Turns a ZodError into { field: [messageKey] }. */
export function zodFieldErrors(error: z.ZodError): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.length ? issue.path.map(String).join(".") : "_form";
    let message = issue.message;
    if (issue.code === "unrecognized_keys") message = "v.unknownField";
    else if (!/^[a-z]+(\.[A-Za-z0-9_]+)+$/.test(message)) message = "v.invalid"; // only translation keys reach the UI
    (out[key] ??= []).push(message);
  }
  return out;
}
