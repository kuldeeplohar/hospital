import "server-only";
import type { z } from "zod";
import { systemActor, type Actor } from "@/modules/core/domain/types";
import type { ModuleKey } from "@/modules/registry";
import type { ActionResult } from "./action-result";
import { handleActionError } from "./action";
import { requestMeta, currentTenant, docLinksFor } from "./auth/context";
import { createTenantContainer, type TenantContainer } from "./container";
import { rateLimit } from "./db/rate-limit";
import { ModuleDisabledError, RateLimitedError, ReadOnlyError, ValidationError, ForbiddenError } from "./errors";
import { zodFieldErrors } from "./validation/fields";
import type { ResolvedTenant } from "./tenancy/resolve";

/** Actions for the public clinic website: no login, rate-limited per IP, module checked, strict input. */
export function publicAction<S extends z.ZodType, T>(
  name: string,
  opts: { schema: S; module: ModuleKey; limit: { max: number; windowSeconds: number }; write?: boolean },
  handler: (input: z.output<S>, ctx: { tenant: ResolvedTenant; services: TenantContainer; actor: Actor; ip: string | null }) => Promise<T>,
): (raw: z.input<S>) => Promise<ActionResult<T>> {
  return async (raw) => {
    const meta = await requestMeta();
    try {
      const tenant = await currentTenant();
      if (!tenant) throw new ForbiddenError("errors.noTenant", "NO_TENANT");
      if (!tenant.modules.has(opts.module)) throw new ModuleDisabledError(opts.module);
      if (opts.write && tenant.access.mode === "READ_ONLY") throw new ReadOnlyError();
      if (!(await rateLimit(`public:${name}:${tenant.client.id}:${meta.ip ?? "unknown"}`, opts.limit.max, opts.limit.windowSeconds))) throw new RateLimitedError();
      const parsed = opts.schema.safeParse(raw);
      if (!parsed.success) throw new ValidationError(zodFieldErrors(parsed.error));
      const services = createTenantContainer(tenant.db, { docLinks: docLinksFor(meta.host) });
      const branch = await services.repos.branches.defaultBranch();
      const actor = { ...systemActor("website", branch.id, meta.requestId), ip: meta.ip };
      return { ok: true, data: await handler(parsed.data, { tenant, services, actor, ip: meta.ip }) };
    } catch (err) {
      return handleActionError(err, meta.requestId, name);
    }
  };
}
