import pino from "pino";

/**
 * Structured logger. Never log names, phone numbers, clinical data, message
 * bodies or tokens: the redact list below is a safety net, not permission.
 */
export const REDACT_PATHS = [
  "name", "*.name", "phone", "*.phone", "toPhone", "*.toPhone", "fromPhone", "*.fromPhone",
  "email", "*.email", "password", "*.password", "token", "*.token", "secret", "*.secret",
  "body", "*.body", "text", "*.text", "diagnosis", "*.diagnosis", "notes", "*.notes",
  "authorization", "*.authorization", "cookie", "*.cookie", "headers.cookie", "headers.authorization",
  "dbUrl", "*.dbUrl", "connectionString", "*.connectionString", "apiKey", "*.apiKey",
];

export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  redact: { paths: REDACT_PATHS, censor: "[redacted]" },
  base: { app: "clinic-setu" },
});

/** Removes anything that looks like personal data from free text (error messages). */
export function scrubText(input: string): string {
  return input
    .replace(/\+?\d[\d\s-]{8,}\d/g, "[number]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]")
    .replace(/postgres(ql)?:\/\/[^\s"']+/gi, "[db-url]")
    .replace(/(token|key|secret|password)=[^&\s]+/gi, "$1=[redacted]");
}
