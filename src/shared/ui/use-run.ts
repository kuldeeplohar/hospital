"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { Warning } from "@/shared/errors";
import { useI18n } from "@/shared/i18n/client";

/** Loose shape of a server action result, enough for small buttons and forms. */
export type RunResult =
  | { ok: true; data: unknown }
  | { ok: false; error: { code: string; message: string; params?: Record<string, string | number>; fieldErrors?: Record<string, string[]>; warnings?: Warning[] } };

/**
 * Runs a server action, refreshes the page on success and keeps a translated
 * error (first field error, else the message). Warnings are returned to the
 * caller through onWarnings so it can ask for a reason.
 */
export function useRun() {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<RunResult>, onOk?: (d: unknown) => void, onWarnings?: (w: Warning[]) => void) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (r.ok) {
        onOk?.(r.data);
        router.refresh();
        return;
      }
      if (r.error.code === "WARNINGS_REQUIRE_REASON" && r.error.warnings && onWarnings) {
        onWarnings(r.error.warnings);
        return;
      }
      setError(t(Object.values(r.error.fieldErrors ?? {})[0]?.[0] ?? r.error.message, r.error.params));
    });
  return { run, pending, error, setError, t };
}
