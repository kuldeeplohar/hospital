"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import React, { useCallback, useRef, useState, type ReactNode } from "react";
import { useForm, type DefaultValues, type FieldValues, type Path, type UseFormReturn } from "react-hook-form";
import type { z } from "zod";
import type { ActionResult } from "@/shared/action-result";
import type { AcknowledgedWarning, Warning } from "@/shared/errors";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "./button";
import { Field, Textarea } from "./form-controls";
import { Alert } from "./display";

/**
 * 32 random hex characters. Uses getRandomValues, not randomUUID: browsers offer randomUUID only on
 * https and localhost, so on a plain-http address (a test server by IP) every form would crash.
 */
export function newIdempotencyKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

interface Options<TValues extends FieldValues, TData> {
  schema: z.ZodType;
  defaultValues: DefaultValues<TValues>;
  action: (values: TValues & { acknowledgedWarnings?: AcknowledgedWarning[]; idempotencyKey?: string }) => Promise<ActionResult<TData>>;
  onSuccess?: (data: TData, form: UseFormReturn<TValues>) => void;
  /** Adds a fresh idempotency key that stays the same across retries until success. */
  idempotent?: boolean;
  /** Fields the server knows but are not in the schema (e.g. ids) can be merged in here. */
  extra?: () => Record<string, unknown>;
}

/**
 * Client form helper: quick browser-side check with the shared Zod schema,
 * then the server action (whose check is the one that counts). Server field
 * errors are shown beside their fields, typed values are kept and focus moves
 * to the first error. Warn-level rules open a dialog asking for a reason.
 */
export function useActionForm<TValues extends FieldValues, TData>(opts: Options<TValues, TData>) {
  const { t } = useI18n();
  const form = useForm<TValues>({
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    resolver: zodResolver(opts.schema as any) as never,
    defaultValues: opts.defaultValues,
    mode: "onTouched",
    shouldFocusError: true,
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<Warning[] | null>(null);
  const [pending, setPending] = useState(false);
  const keyRef = useRef<string>(newIdempotencyKey());
  const lastValues = useRef<TValues | null>(null);

  const submitValues = useCallback(
    async (values: TValues, acknowledged: AcknowledgedWarning[] = []) => {
      setPending(true);
      setFormError(null);
      try {
        const payload = {
          ...values,
          ...(opts.extra?.() ?? {}),
          ...(acknowledged.length ? { acknowledgedWarnings: acknowledged } : {}),
          ...(opts.idempotent ? { idempotencyKey: keyRef.current } : {}),
        };
        const res = await opts.action(payload);
        if (res.ok) {
          setWarnings(null);
          keyRef.current = newIdempotencyKey();
          opts.onSuccess?.(res.data, form);
          return;
        }
        const err = res.error;
        if (err.code === "WARNINGS_REQUIRE_REASON" && err.warnings) {
          lastValues.current = values;
          setWarnings(err.warnings);
          return;
        }
        let firstField: string | null = null;
        if (err.fieldErrors) {
          for (const [field, messages] of Object.entries(err.fieldErrors)) {
            if (field === "_form") continue;
            const msg = messages[0];
            if (!msg) continue;
            firstField ??= field;
            form.setError(field as Path<TValues>, { type: "server", message: msg }, { shouldFocus: false });
          }
        }
        if (firstField) {
          try {
            form.setFocus(firstField as Path<TValues>);
          } catch {
            /* field without a registered input */
          }
        }
        const formLevel = err.fieldErrors?._form?.[0];
        setFormError(t(formLevel && formLevel !== "v.unknownField" ? formLevel : err.message, { ...(err.params ?? {}), requestId: err.requestId }));
      } catch {
        setFormError(navigator.onLine ? t("errors.internal") : t("states.offlineBody"));
      } finally {
        setPending(false);
      }
    },
    [form, opts, t],
  );

  const onSubmit = (e?: React.BaseSyntheticEvent) => form.handleSubmit((values) => submitValues(values))(e);

  /** Error message for a field, translated. */
  const fieldError = (name: Path<TValues>): string | undefined => {
    const parts = String(name).split(".");
    let node: unknown = form.formState.errors;
    for (const p of parts) node = (node as Record<string, unknown> | undefined)?.[p];
    const message = (node as { message?: string } | undefined)?.message;
    return message ? t(message) : undefined;
  };

  const warningDialog: ReactNode = warnings ? (
    <WarningDialog
      warnings={warnings}
      pending={pending}
      onCancel={() => setWarnings(null)}
      onConfirm={(acks) => lastValues.current && submitValues(lastValues.current, acks)}
    />
  ) : null;

  return { form, onSubmit, pending, formError, fieldError, warningDialog, setFormError };
}

function WarningDialog({
  warnings, pending, onCancel, onConfirm,
}: {
  warnings: Warning[];
  pending: boolean;
  onCancel: () => void;
  onConfirm: (acks: AcknowledgedWarning[]) => void;
}) {
  const { t } = useI18n();
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const missing = warnings.some((w) => (reasons[w.code] ?? "").trim().length < 3);
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="warn-title" className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-md bg-surface p-4 shadow-lg">
        <h2 id="warn-title" className="text-lg font-semibold">{t("errors.warningsRequireReason")}</h2>
        <div className="mt-3 space-y-4">
          {warnings.map((w) => (
            <div key={w.code}>
              <Alert tone="warning" title={t(w.message, w.params)} />
              <Field id={`reason-${w.code}`} label={t("common.reason")} required className="mt-2">
                <Textarea
                  id={`reason-${w.code}`}
                  value={reasons[w.code] ?? ""}
                  maxLength={500}
                  onChange={(e) => setReasons((r) => ({ ...r, [w.code]: e.target.value }))}
                />
              </Field>
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onCancel}>{t("common.cancel")}</Button>
          <Button
            type="button"
            disabled={missing || pending}
            onClick={() => onConfirm(warnings.map((w) => ({ code: w.code, reason: (reasons[w.code] ?? "").trim() })))}
          >
            {pending ? t("common.saving") : t("common.confirm")}
          </Button>
        </div>
      </div>
    </div>
  );
}
