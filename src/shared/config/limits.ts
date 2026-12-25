/**
 * All validation limits in one typed place. Clinical limits here are only the
 * defaults for a new client; each client changes them in settings, approved by
 * their own doctor (see clinical-ranges setting).
 */
export const limits = {
  name: { min: 2, max: 100 },
  notes: { max: 2000 },
  shortText: { max: 200 },
  address: { max: 300 },
  ageYears: { max: 120 },
  password: { min: 12, max: 128 },
  file: { maxBytes: 10 * 1024 * 1024, allowedMime: ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const },
  dicom: { maxBytes: 200 * 1024 * 1024 },
  slotMinutes: { min: 5, max: 120 },
  bookingHoldMinutes: 5,
  bookingWindowDays: { min: 1, max: 365 },
  prescription: { maxItems: 30, longDurationDays: 90, maxDurationDays: 3650 },
  billing: { maxLines: 200, maxQuantity: 10_000, maxAmountPaise: 1_00_00_00_000 },
  whatsapp: { maxUnclearReplies: 3, conversationTimeoutMinutes: 30, freeFormWindowHours: 24 },
  documentLink: { ttlMinutes: 60 * 24, maxDobAttempts: 5 },
  list: { defaultPageSize: 25, maxPageSize: 100 },
} as const;

/** Default clinical warning ranges (Warn level). Each client's doctor approves their own. */
export const defaultClinicalRanges = {
  pulse: { min: 50, max: 120 },
  respRate: { min: 10, max: 30 },
  systolic: { min: 90, max: 160 },
  diastolic: { min: 60, max: 100 },
  spo2: { min: 92, max: 100 },
  temperatureC: { min: 35.5, max: 38.0 },
  bloodSugar: { min: 70, max: 200 },
  weightKg: { min: 2, max: 200 },
  heightCm: { min: 40, max: 220 },
} as const;
export type ClinicalRanges = { [K in keyof typeof defaultClinicalRanges]: { min: number; max: number } };

/** Hard (Block level) impossible-value limits for vitals. */
export const vitalsHardLimits = {
  pulse: { min: 1, max: 300 },
  respRate: { min: 1, max: 120 },
  systolic: { min: 1, max: 300 },
  diastolic: { min: 1, max: 250 },
  spo2: { min: 1, max: 100 },
  temperatureC: { min: 25, max: 45 },
  bloodSugar: { min: 1, max: 2000 },
  weightKg: { min: 0.2, max: 400 },
  heightCm: { min: 20, max: 280 },
  painScore: { min: 0, max: 10 },
} as const;
