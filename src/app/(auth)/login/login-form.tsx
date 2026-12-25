"use client";
import { useRouter } from "next/navigation";
import { loginSchema } from "@/modules/auth/schemas/login.schemas";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Field, Input } from "@/shared/ui/form-controls";
import { useActionForm } from "@/shared/ui/use-action-form";
import { signInAction } from "../actions";

export function LoginForm({ locked }: { locked: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const { form, onSubmit, pending, formError, fieldError } = useActionForm<{ email: string; password: string }, { next: string; redirectTo: string }>({
    schema: loginSchema,
    defaultValues: { email: "", password: "" },
    action: (v) => signInAction(v),
    onSuccess: (d) => router.replace(d.redirectTo),
  });
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {locked ? <Alert tone="info" title={t("auth.lockedTitle")}>{t("auth.lockedBody")}</Alert> : null}
      {formError ? <Alert tone="danger">{formError}</Alert> : null}
      <Field id="email" label={t("common.email")} error={fieldError("email")} required>
        <Input id="email" type="email" autoComplete="username" inputMode="email" aria-invalid={!!fieldError("email")} aria-describedby={fieldError("email") ? "email-error" : undefined} {...form.register("email")} />
      </Field>
      <Field id="password" label={t("auth.password")} error={fieldError("password")} required>
        <Input id="password" type="password" autoComplete="current-password" aria-invalid={!!fieldError("password")} aria-describedby={fieldError("password") ? "password-error" : undefined} {...form.register("password")} />
      </Field>
      <Button type="submit" className="w-full" disabled={pending}>{pending ? t("auth.signingIn") : t("auth.signIn")}</Button>
    </form>
  );
}
