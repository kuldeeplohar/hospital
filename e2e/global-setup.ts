import { config } from "dotenv";
import pg from "pg";

/** Resets the demo owner's two-step verification so the owner journey can set it up again. */
export default async function globalSetup() {
  config({ quiet: true });
  const c = new pg.Client({ connectionString: process.env.CONTROL_DATABASE_URL });
  await c.connect();
  try {
    await c.query(`DELETE FROM "twoFactor" WHERE "userId" IN (SELECT id FROM "user" WHERE email = 'owner@demo-small.test')`);
    await c.query(`UPDATE "user" SET "twoFactorEnabled" = false WHERE email = 'owner@demo-small.test'`);
    await c.query(`DELETE FROM "session" WHERE "userId" IN (SELECT id FROM "user" WHERE email LIKE '%@demo-small.test')`);
    await c.query(`DELETE FROM "rateLimit"`);
  } finally {
    await c.end();
  }
}
