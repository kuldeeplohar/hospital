import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins/two-factor";
import { brand } from "@/shared/config/brand";
import { controlDb } from "@/shared/db/control";
import { env, rootHost } from "@/shared/env";

function allowedHosts(): string[] {
  const root = rootHost();
  const extra = env()
    .AUTH_ALLOWED_HOSTS.split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return [root, `*.${root}`, ...extra];
}

function createAuth() {
  const e = env();
  const appUrl = new URL(e.APP_URL);
  return betterAuth({
    appName: brand.name,
    secret: e.AUTH_SECRET,
    baseURL: {
      allowedHosts: allowedHosts(),
      protocol: appUrl.protocol === "https:" ? "https" : "http",
      fallback: e.APP_URL,
    },
    trustedOrigins: allowedHosts().map((h) => `${appUrl.protocol}//${h}`),
    database: prismaAdapter(controlDb(), { provider: "postgresql" }),
    emailAndPassword: {
      enabled: true,
      // Staff accounts are created by an owner/admin or the super admin, never by self sign-up.
      disableSignUp: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
    },
    user: {
      additionalFields: {
        platformRole: { type: "string", required: false, input: false },
        locale: { type: "string", required: false, defaultValue: "en", input: false },
      },
    },
    session: {
      expiresIn: 60 * 60 * 12,
      updateAge: 60 * 30,
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 120,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/two-factor/*": { window: 60, max: 5 },
        "/change-password": { window: 60, max: 5 },
      },
    },
    advanced: {
      cookiePrefix: "setu",
      useSecureCookies: appUrl.protocol === "https:",
      ipAddress: { ipAddressHeaders: ["x-forwarded-for", "x-real-ip"] },
    },
    plugins: [twoFactor({ issuer: brand.name }), nextCookies()],
  });
}

type Auth = ReturnType<typeof createAuth>;
const globalForAuth = globalThis as unknown as { __auth?: Auth };

export function auth(): Auth {
  globalForAuth.__auth ??= createAuth();
  return globalForAuth.__auth;
}
