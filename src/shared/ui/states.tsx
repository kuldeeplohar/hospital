import { AlertTriangle, Ban, Inbox, Lock, PowerOff, WifiOff } from "lucide-react";
import type { ReactNode } from "react";
import { getT } from "@/shared/i18n/server";

export type StateKind = "empty" | "error" | "forbidden" | "module-off" | "offline" | "read-only" | "no-tenant" | "not-found";

const icons: Record<StateKind, ReactNode> = {
  empty: <Inbox aria-hidden className="size-10 text-muted-foreground" />,
  error: <AlertTriangle aria-hidden className="size-10 text-danger" />,
  forbidden: <Ban aria-hidden className="size-10 text-warning" />,
  "module-off": <PowerOff aria-hidden className="size-10 text-muted-foreground" />,
  offline: <WifiOff aria-hidden className="size-10 text-warning" />,
  "read-only": <Lock aria-hidden className="size-10 text-warning" />,
  "no-tenant": <Ban aria-hidden className="size-10 text-muted-foreground" />,
  "not-found": <Inbox aria-hidden className="size-10 text-muted-foreground" />,
};

const keys: Record<StateKind, [string, string]> = {
  empty: ["states.emptyTitle", "states.emptyBody"],
  error: ["states.errorTitle", "states.errorBody"],
  forbidden: ["states.forbiddenTitle", "states.forbiddenBody"],
  "module-off": ["states.moduleOffTitle", "states.moduleOffBody"],
  offline: ["states.offlineTitle", "states.offlineBody"],
  "read-only": ["states.readOnlyTitle", "states.readOnlyBody"],
  "no-tenant": ["states.noTenantTitle", "states.noTenantBody"],
  "not-found": ["states.notFoundTitle", "states.notFoundBody"],
};

export async function StateView({ kind, title, body, action, requestId }: { kind: StateKind; title?: string; body?: string; action?: ReactNode; requestId?: string }) {
  const { t } = await getT();
  const [tk, bk] = keys[kind];
  return (
    <div role={kind === "error" ? "alert" : "status"} className="mx-auto flex max-w-lg flex-col items-center gap-3 rounded-md border border-dashed border-border bg-surface px-6 py-10 text-center">
      {icons[kind]}
      <h2 className="text-lg font-semibold">{title ?? t(tk)}</h2>
      <p className="text-muted-foreground">{body ?? t(bk, { requestId: requestId ?? "-" })}</p>
      {action}
    </div>
  );
}
