/**
 * Long-running job worker (npm run worker). Uses pg-boss on the control
 * database; no Redis. Jobs are per client; the module switch is checked again
 * here before every run, so switching a module off stops its jobs.
 */
import "dotenv/config";
import { PgBoss } from "pg-boss";
import { MODULES } from "@/modules/registry";
import { createControlRepositories } from "@/modules/platform/repositories/control.prisma.repository";
import { effectiveModules } from "@/modules/registry";
import { controlDb } from "@/shared/db/control";
import { tenantPools } from "@/shared/db/tenant";
import { loadEnv } from "@/shared/env";
import { logger, scrubText } from "@/shared/logger";
import { schedules, tenantHandlers } from "./handlers";
import { runTenantJob } from "./runner";

const FANOUT_SUFFIX = ".fanout";

async function main() {
  const env = loadEnv();
  const boss = new PgBoss({ connectionString: env.CONTROL_DATABASE_URL, schema: "pgboss", max: 5 });
  boss.on("error", (err: unknown) => logger.error({ err: scrubText(String(err)) }, "pg-boss error"));
  await boss.start();

  const jobNames = new Set(MODULES.flatMap((m) => [...m.jobs]).filter((j) => tenantHandlers[j]));
  for (const name of jobNames) {
    await boss.createQueue(name, { retryLimit: 5, retryDelay: 30, retryBackoff: true, expireInSeconds: 900 });
    await boss.createQueue(`${name}${FANOUT_SUFFIX}`, { retryLimit: 2, retryDelay: 60 });

    // Per-client job: one client, module checked inside runTenantJob.
    await boss.work<{ clientId: string; data?: Record<string, unknown> }>(name, { batchSize: 1 }, async ([job]) => {
      if (!job) return;
      const outcome = await runTenantJob(name, job.data.clientId, job.data.data ?? {});
      if (outcome !== "done") logger.info({ job: name, clientId: job.data.clientId, outcome }, "job skipped");
    });

    // Fan-out: enqueue one job per client that has the module switched on.
    await boss.work(`${name}${FANOUT_SUFFIX}`, { batchSize: 1 }, async () => {
      const repos = createControlRepositories(controlDb());
      const moduleKey = MODULES.find((m) => (m.jobs as readonly string[]).includes(name))!.key;
      for (const c of await repos.clients.listAll()) {
        const enabled = effectiveModules(c.type, await repos.clients.listModules(c.id));
        if (!enabled.has(moduleKey as never)) continue;
        const minute = new Date().toISOString().slice(0, 16);
        await boss.send(name, { clientId: c.id }, { singletonKey: `${c.id}:${minute}` });
      }
    });
  }

  for (const s of schedules) {
    if (!jobNames.has(s.job)) continue;
    await boss.schedule(`${s.job}${FANOUT_SUFFIX}`, s.cron, {}, { tz: "Asia/Kolkata" });
  }
  // Fast outbox relay loop: replies should leave within seconds, not on the next cron minute.
  let relaying = false;
  const relayTimer = setInterval(async () => {
    if (relaying) return;
    relaying = true;
    try {
      const repos = createControlRepositories(controlDb());
      for (const c of await repos.clients.listAll()) {
        if (!effectiveModules(c.type, await repos.clients.listModules(c.id)).has("whatsapp")) continue;
        await runTenantJob("whatsapp.relay-outbox", c.id, {}).catch((err) => logger.error({ clientId: c.id, err: scrubText(String(err)) }, "relay failed"));
      }
    } finally {
      relaying = false;
    }
  }, 10_000);
  relayTimer.unref();

  logger.info({ queues: [...jobNames] }, "worker started");

  const shutdown = async () => {
    logger.info("worker stopping");
    await boss.stop({ graceful: true, timeout: 20_000 });
    await tenantPools().closeAll();
    await controlDb().$disconnect();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  logger.fatal({ err: scrubText(String(err)) }, "worker crashed");
  process.exit(1);
});
