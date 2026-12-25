import "server-only";
import { PgBoss } from "pg-boss";
import { logger, scrubText } from "@/shared/logger";

/**
 * Lightweight pg-boss client for the web process: it only sends jobs (no
 * supervision or scheduling); the worker process runs them.
 */
const globalForBoss = globalThis as unknown as { __boss?: Promise<PgBoss> };

async function sender(): Promise<PgBoss> {
  globalForBoss.__boss ??= (async () => {
    const boss = new PgBoss({ connectionString: process.env.CONTROL_DATABASE_URL!, schema: "pgboss", max: 2, supervise: false, schedule: false, migrate: false });
    boss.on("error", (err: unknown) => logger.error({ err: scrubText(String(err)) }, "pg-boss sender error"));
    await boss.start();
    return boss;
  })();
  return globalForBoss.__boss;
}

export async function enqueueJob(name: string, data: { clientId: string; data?: Record<string, unknown> }, opts: { singletonKey?: string } = {}): Promise<boolean> {
  try {
    const boss = await sender();
    await boss.send(name, data, opts.singletonKey ? { singletonKey: opts.singletonKey } : {});
    return true;
  } catch (err) {
    // The message is safely stored; the worker's periodic sweep will pick it up.
    logger.warn({ job: name, err: scrubText(String(err)) }, "could not enqueue job");
    return false;
  }
}
