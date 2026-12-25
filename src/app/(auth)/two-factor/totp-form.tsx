"use client";
import { useRouter } from "next/navigation";
import { totpSchema } from "@/modules/auth/schemas/login.schemas";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Field, Input } from "@/shared/ui/form-controls";
import { useActionForm } from "@/shared/ui/use-action-form";
import { verifyTotpAction } from "../actions";

export function TotpForm() {
  const { t } = useI18n();
  const router = useRouter();
  const { form, onSubmit, pending, formError, fieldError } = useActionForm<{ code: string }, { redirectTo: string }>({
    schema: totpSchema,
    defaultValues: { code: "" },
    action: (v) => verifyTotpAction(v),
    onSuccess: (d) => router.replace(d.redirectTo),
  });
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {formError ? <Alert tone="danger">{formError}</Alert> : null}
      <Field id="code" label={t("auth.twoFactorCode")} error={fieldError("code")} required>
        <Input id="code" inputMode="numeric" autoComplete="one-time-code" maxLength={8} aria-invalid={!!fieldError("code")} {...form.register("code")} />
      </Field>
      <Button type="submit" className="w-full" disabled={pending}>{pending ? t("common.saving") : t("auth.verify")}</Button>
    </form>
  );
}
