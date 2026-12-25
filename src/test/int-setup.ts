import { inject } from "vitest";
import { randomBytes } from "node:crypto";

const adminUrl = inject("adminUrl");
process.env.TENANT_DATABASE_ADMIN_URL = adminUrl;
process.env.APP_URL ??= "http://localhost:3000";
process.env.AUTH_SECRET ??= randomBytes(32).toString("base64url");
process.env.ENCRYPTION_KEYS ??= `v1:${randomBytes(32).toString("base64")}`;
(process.env as Record<string, string>).NODE_ENV = "test";
