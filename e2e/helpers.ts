import { createHmac } from "node:crypto";
import { expect, type Page } from "@playwright/test";

export const PASSWORD = process.env.DEMO_PASSWORD ?? "Setu-Demo-2026!";
export const clinic = (slug: string) => `http://${slug}.localhost:3000`;

export async function login(page: Page, slug: string, email: string, opts: { expectSuccess?: boolean } = {}) {
  await page.goto(`${clinic(slug)}/login`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  if (opts.expectSuccess !== false) await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45_000 });
}

/** RFC 6238 TOTP (SHA-1, 30 s, 6 digits) from a base32 secret. */
export function totp(secret: string, now = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of secret.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  const bytes = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 30_000)));
  const h = createHmac("sha1", bytes).update(counter).digest();
  const off = h[h.length - 1]! & 0xf;
  const code = (h.readUInt32BE(off) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, "0");
}

export async function noHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
}

import { config } from "dotenv";
import pg from "pg";

/** Clears the demo owner's two-step verification so the setup journey can run again. */
export async function resetOwnerTwoFactor() {
  config({ quiet: true });
  const c = new pg.Client({ connectionString: process.env.CONTROL_DATABASE_URL });
  await c.connect();
  try {
    await c.query(`DELETE FROM "twoFactor" WHERE "userId" IN (SELECT id FROM "user" WHERE email = 'owner@demo-small.test')`);
    await c.query(`UPDATE "user" SET "twoFactorEnabled" = false WHERE email = 'owner@demo-small.test'`);
  } finally {
    await c.end();
  }
}
