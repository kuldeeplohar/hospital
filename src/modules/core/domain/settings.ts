import { z } from "zod";
import { defaultClinicalRanges } from "@/shared/config/limits";
import { f } from "@/shared/validation/fields";

/** Typed client settings. Each key is validated on read and on write. */

const range = z.strictObject({ min: z.number(), max: z.number() }).refine((r) => r.min < r.max, "v.range.order");

export const settingSchemas = {
  "clinic.profile": z.strictObject({
    displayName: f.text(120),
    address: f.optionalText(300),
    phone: f.optionalMobile(),
    email: f.optionalEmail(),
    mapUrl: z.preprocess((v) => (v === "" ? undefined : v), z.url().max(500).optional()),
    timings: f.optionalText(300),
    gstin: f.gstin(),
    stateCode: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^\d{2}$/, "v.stateCode").optional()),
  }),
  "clinical.ranges": z.strictObject({
    ranges: z.strictObject(Object.fromEntries(Object.keys(defaultClinicalRanges).map((k) => [k, range])) as Record<keyof typeof defaultClinicalRanges, typeof range>),
    approvedByDoctor: z.string().max(100).nullable(),
    approvedAt: z.string().nullable(),
  }),
  billing: z.strictObject({
    invoicePrefix: z.string().regex(/^[A-Z0-9/-]{1,12}$/, "v.prefix"),
    receiptPrefix: z.string().regex(/^[A-Z0-9/-]{1,12}$/, "v.prefix"),
    counters: z.array(z.string().regex(/^[A-Z0-9_-]{1,20}$/)).min(1),
    /** Max discount a role may give without escalation, in basis points of the bill. */
    discountLimitBp: z.record(z.string(), z.number().int().min(0).max(10_000)),
    /** Above this, staff must confirm with a reason (Warn). */
    usualDiscountBp: z.number().int().min(0).max(10_000),
    taxNote: z.string().max(300),
  }),
  "consent.text": z.strictObject({
    version: z.string().max(20),
    essential: z.strictObject({ en: z.string().max(2000), hi: z.string().max(2000) }),
    marketing: z.strictObject({ en: z.string().max(2000), hi: z.string().max(2000) }),
    dataProcessing: z.strictObject({ en: z.string().max(2000), hi: z.string().max(2000) }),
  }),
  website: z.strictObject({
    onlineBooking: z.boolean(),
    headline: z.string().max(120),
    about: z.string().max(2000),
    services: z.array(z.string().min(1).max(80)).max(30),
    reviewUrl: z.preprocess((v) => (v === "" ? undefined : v), z.url().max(500).optional()),
  }),
  "ot.consent": z.strictObject({
    version: z.string().min(1).max(20),
    en: z.string().min(10).max(4000),
    hi: z.string().min(10).max(4000),
  }),
  "opd.options": z.strictObject({
    tokenPrefixByDoctor: z.boolean(),
    autoCreateConsultationCharge: z.boolean(),
    noShowAfterMinutes: z.number().int().min(15).max(600),
  }),
} as const;

export type SettingKey = keyof typeof settingSchemas;
export type SettingValue<K extends SettingKey> = z.output<(typeof settingSchemas)[K]>;

export const settingDefaults: { [K in SettingKey]: SettingValue<K> } = {
  "clinic.profile": { displayName: "Clinic", address: undefined, phone: undefined, email: undefined, mapUrl: undefined, timings: undefined, gstin: undefined, stateCode: undefined },
  "clinical.ranges": { ranges: structuredClone(defaultClinicalRanges) as never, approvedByDoctor: null, approvedAt: null },
  billing: {
    invoicePrefix: "INV",
    receiptPrefix: "RCP",
    counters: ["MAIN"],
    discountLimitBp: { owner: 10_000, admin: 5_000, reception: 1_000, accounts: 2_000, pharmacy: 500 },
    usualDiscountBp: 1_000,
    taxNote: "Tax rates and HSN/SAC codes must be confirmed by your accountant.",
  },
  "consent.text": {
    version: "2026-01",
    essential: {
      en: "I agree to receive appointment, bill, prescription and report messages from the clinic on this number.",
      hi: "मैं इस नंबर पर क्लिनिक से अपॉइंटमेंट, बिल, पर्चा और रिपोर्ट के संदेश पाने के लिए सहमत हूँ।",
    },
    marketing: {
      en: "I agree to receive health camp, offer and review messages. I can stop them any time by sending STOP.",
      hi: "मैं हेल्थ कैंप, ऑफ़र और रिव्यू के संदेश पाने के लिए सहमत हूँ। STOP या BAND KARO भेजकर कभी भी बंद कर सकता/सकती हूँ।",
    },
    dataProcessing: {
      en: "I agree that the clinic may store my health records to treat me.",
      hi: "मैं सहमत हूँ कि क्लिनिक मेरे इलाज के लिए मेरे स्वास्थ्य रिकॉर्ड रख सकता है।",
    },
  },
  website: { onlineBooking: true, headline: "Caring for your family", about: "", services: ["General consultation", "Child care", "Health check-up"] },
  "ot.consent": {
    version: "draft-1",
    en: "The doctor has explained the operation, why it is needed, other choices, the expected benefits and the possible risks, including anaesthesia risks. I had the chance to ask questions. I agree to the operation and to any urgent extra step the team must take for my safety during it. (Draft wording: the hospital must review it before use.)",
    hi: "डॉक्टर ने मुझे ऑपरेशन, उसकी ज़रूरत, दूसरे विकल्प, अपेक्षित फ़ायदे और बेहोशी सहित संभावित जोखिम समझाए हैं। मुझे सवाल पूछने का मौका मिला। मैं ऑपरेशन और उसके दौरान मेरी सुरक्षा के लिए ज़रूरी किसी भी अतिरिक्त कदम के लिए सहमत हूँ। (ड्राफ़्ट: इस्तेमाल से पहले अस्पताल इसकी समीक्षा करे।)",
  },
  "opd.options": { tokenPrefixByDoctor: false, autoCreateConsultationCharge: true, noShowAfterMinutes: 120 },
};
