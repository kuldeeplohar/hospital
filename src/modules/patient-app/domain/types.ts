/** Patient app sign-in rules. */
export const LOGIN_CODE_TTL_MS = 5 * 60_000;
export const LOGIN_CODE_MAX_ATTEMPTS = 5;
/** At most this many codes per phone in the window. */
export const LOGIN_CODES_PER_WINDOW = 3;
export const LOGIN_CODE_WINDOW_MS = 15 * 60_000;
export const PATIENT_SESSION_TTL_MS = 30 * 24 * 60 * 60_000;
export const PATIENT_SESSION_COOKIE = "setu_pat";

/** Six digits, never starting with 0 so it is not shortened by spreadsheets or keypads. */
export function isLoginCode(v: string): boolean {
  return /^[1-9]\d{5}$/.test(v);
}
