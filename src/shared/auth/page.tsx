import "server-only";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { StateView } from "@/shared/ui/states";
import { checkAccess, loadClinicContext, type AccessRequirement, type ClinicContext, type GuardFailure } from "./context";

export type PageGuard = { ok: true; ctx: ClinicContext } | { ok: false; element: ReactNode };

export function failureElement(f: GuardFailure): ReactNode {
  switch (f.reason) {
    case "UNAUTHENTICATED":
    case "NOT_MEMBER":
      redirect("/login");
    case "TWO_FACTOR_SETUP":
      redirect("/account/security?setup=1");
    case "NO_TENANT":
      return <StateView kind="no-tenant" />;
    case "MODULE_OFF":
      return <StateView kind="module-off" />;
    case "READ_ONLY":
      return <StateView kind="read-only" />;
    default:
      return <StateView kind="forbidden" />;
  }
}

/** Every clinic page starts with this: tenant, membership, module, permission. */
export async function guardPage(req: AccessRequirement = {}): Promise<PageGuard> {
  const loaded = await loadClinicContext();
  if (!loaded.ok) return { ok: false, element: failureElement(loaded.failure) };
  const failure = checkAccess(loaded.ctx, { write: false, ...req });
  if (failure) return { ok: false, element: failureElement(failure) };
  return { ok: true, ctx: loaded.ctx };
}
