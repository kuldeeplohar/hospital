/** Input normalisation applied before every check. */

const HINDI_DIGITS = "०१२३४५६७८९";

export function hindiDigitsToAscii(input: string): string {
  let out = "";
  for (const ch of input) {
    const idx = HINDI_DIGITS.indexOf(ch);
    out += idx >= 0 ? String(idx) : ch;
  }
  return out;
}

/** Trim, Unicode NFC, Hindi digits to 0-9, collapse inner whitespace, drop control chars. */
export function normalizeText(input: string, opts: { multiline?: boolean } = {}): string {
  let s = hindiDigitsToAscii(input.normalize("NFC"));
  if (opts.multiline) {
    // keep newlines and tabs, drop other control characters
    s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").replace(/\r\n?/g, "\n");
    return s.replace(/[ \t]+\n/g, "\n").trim();
  }
  s = s.replace(/[\u0000-\u001F\u007F]/g, " ");
  return s.replace(/\s+/g, " ").trim();
}

export function normalizeUnknown(value: unknown, opts: { multiline?: boolean } = {}): unknown {
  return typeof value === "string" ? normalizeText(value, opts) : value;
}

/** For search: lower-case, accents/marks kept (Hindi matras matter), single spaces. */
export function searchKey(input: string): string {
  return normalizeText(input).toLowerCase();
}
