import { moduleOfJob } from "@/modules/registry";
import { systemActor } from "@/modules/core/domain/types";
import { createTenantContainer } from "@/shared/container";
import { logger, scrubText } from "@/shared/logger";
import { resolveTenantById } from "@/shared/tenancy/resolve";
import { tenantHandlers } from "./handlers";

export type RunOutcome = "done" | "skipped-module-off" | "skipped-unknown-client" | "skipped-read-only";

/**
 * Runs one job for one client, after checking (again, in the worker) that
 * the job's module is switched on for that client. Read-only clients only run
 * jobs that do not change clinical or financial data.
 */
export async function runTenantJob(name: string, clientId: string, data: Record<string, unknown>, now = new Date()): Promise<RunOutcome> {
  const handler = tenantHandlers[name];
  if (!handler) throw new Error(`No handler for job ${name}`);
  const tenant = await resolveTenantById(clientId);
  if (!tenant) return "skipped-unknown-client";
  const moduleKey = moduleOfJob(name);
  if (!moduleKey || !tenant.modules.has(moduleKey)) return "skipped-module-off";
  if (tenant.access.mode === "READ_ONLY" && name !== "platform.cleanup") return "skipped-read-only";
  const services = createTenantContainer(tenant.db);
  const branch = await services.repos.branches.defaultBranch();
  try {
    await handler({ clientId, clientSlug: tenant.client.slug, services, actor: systemActor(`job:${name}`, branch.id), now }, data);
    return "done";
  } catch (err) {
    logger.error({ job: name, clientId, err: scrubText(String(err)) }, "job failed");
    throw err;
  }
}
