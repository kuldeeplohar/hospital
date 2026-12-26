import { z } from "zod";

/**
 * Environment variables, validated once at startup. Importing this module in a
 * process with a missing or malformed variable throws immediately with a clear
 * list of problems (values are never printed).
 */
const boolString = z
  .enum(["true", "false", "1", "0", ""])
  .optional()
  .transform((v) => v === "true" || v === "1");

const encryptionKeys = z
  .string()
  .min(1, "ENCRYPTION_KEYS is required")
  .superRefine((raw, ctx) => {
    for (const part of raw.split(",")) {
      const [version, key] = part.split(":");
      if (!version || !/^v\d+$/.test(version) || !key) {
        ctx.addIssue({ code: "custom", message: "ENCRYPTION_KEYS must look like v1:<base64>,v2:<base64>" });
        return;
      }
      if (Buffer.from(key, "base64").length !== 32) {
        ctx.addIssue({ code: "custom", message: `ENCRYPTION_KEYS ${version} must be 32 bytes (base64)` });
      }
    }
  });

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.url(),
  CONTROL_DATABASE_URL: z.string().startsWith("postgres"),
  TENANT_DATABASE_ADMIN_URL: z.string().startsWith("postgres"),
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters"),
  ENCRYPTION_KEYS: encryptionKeys,
  S3_ENDPOINT: z.string().optional().default(""),
  S3_REGION: z.string().optional().default("ap-south-1"),
  S3_BUCKET: z.string().optional().default(""),
  S3_ACCESS_KEY_ID: z.string().optional().default(""),
  S3_SECRET_ACCESS_KEY: z.string().optional().default(""),
  SMTP_HOST: z.string().optional().default(""),
  SMTP_PORT: z.coerce.number().int().optional().default(587),
  SMTP_USER: z.string().optional().default(""),
  SMTP_PASS: z.string().optional().default(""),
  MAIL_FROM: z.string().optional().default(""),
  SENTRY_DSN: z.string().optional().default(""),
  SINGLE_TENANT: boolString,
  // Extra hostnames (custom client domains) that Better Auth may accept.
  AUTH_ALLOWED_HOSTS: z.string().optional().default(""),
  // Max open tenant pools in one process and connections per pool.
  TENANT_POOL_MAX: z.coerce.number().int().min(1).max(500).default(50),
  TENANT_POOL_CONNECTIONS: z.coerce.number().int().min(1).max(50).default(5),
  TENANT_POOL_IDLE_MS: z.coerce.number().int().min(10_000).default(300_000),
  LOCAL_STORAGE_DIR: z.string().optional().default("storage-local"),
  // Video consultation: "" (off), "mock" (local test page) or "jitsi" (self-hosted Jitsi at VIDEO_JITSI_BASE_URL).
  VIDEO_PROVIDER: z.enum(["", "mock", "jitsi"]).optional().default(""),
  VIDEO_JITSI_BASE_URL: z.string().optional().default(""),
  // White-label WhatsApp panel (Synqer API). Each clinic saves its own login on the WhatsApp screen.
  WHATSAPP_PANEL_BASE_URL: z.url().optional().default("https://backend-v2.synqer.io"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  - ${i.path.join(".") || "env"}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${problems.join("\n")}`);
  }
  if (parsed.data.NODE_ENV === "production" && !parsed.data.S3_BUCKET) {
    throw new Error("Invalid environment configuration:\n  - S3_BUCKET: required in production");
  }
  if (parsed.data.NODE_ENV === "production" && !parsed.data.WHATSAPP_PANEL_BASE_URL.startsWith("https://")) {
    throw new Error("Invalid environment configuration:\n  - WHATSAPP_PANEL_BASE_URL: must use https in production");
  }
  return parsed.data;
}

export function env(): Env {
  cached ??= loadEnv();
  return cached;
}

/** Root host (with port) of the platform, e.g. "localhost:3000" or "clinicsetu.in". */
export function rootHost(): string {
  return new URL(env().APP_URL).host.toLowerCase();
}
