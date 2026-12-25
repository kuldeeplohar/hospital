"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { changePasswordSchema } from "@/modules/auth/schemas/login.schemas";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert, Badge } from "@/shared/ui/display";
import { Field, Input } from "@/shared/ui/form-controls";
import { useActionForm } from "@/shared/ui/use-action-form";
import { changePasswordAction, revokeOtherSessionsAction, revokeSessionAction } from "./actions";

export function AccountForms() {
  const { t } = useI18n();
  const [done, setDone] = useState(false);
  const { form, onSubmit, pending, formError, fieldError } = useActionForm<{ currentPassword: string; newPassword: string }, { done: true }>({
    schema: changePasswordSchema,
    defaultValues: { currentPassword: "", newPassword: "" },
    action: (v) => changePasswordAction(v),
    onSuccess: (_d, f) => { setDone(true); f.reset(); },
  });
  return (
    <form onSubmit={onSubmit} noValidate className="grid max-w-md gap-3">
      {formError ? <Alert tone="danger">{formError}</Alert> : null}
      {done ? <Alert tone="success">{t("auth.passwordChanged")}</Alert> : null}
      <Field id="currentPassword" label={t("auth.currentPassword")} error={fieldError("currentPassword")} required>
        <Input id="currentPassword" type="password" autoComplete="current-password" aria-invalid={!!fieldError("currentPassword")} {...form.register("currentPassword")} />
      </Field>
      <Field id="newPassword" label={t("auth.newPassword")} error={fieldError("newPassword")} required>
        <Input id="newPassword" type="password" autoComplete="new-password" aria-invalid={!!fieldError("newPassword")} {...form.register("newPassword")} />
      </Field>
      <Button type="submit" disabled={pending}>{pending ? t("common.saving") : t("auth.changePassword")}</Button>
    </form>
  );
}

export function SessionRow({ id, current, label, when }: { id: string; current: boolean; label: string; when: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-2">
      <div className="min-w-0">
        <p className="break-words text-sm">{label}</p>
        <p className="text-sm text-muted-foreground">{when}</p>
      </div>
      {current ? <Badge tone="accent">{t("auth.thisDevice")}</Badge> : (
        <Button size="sm" variant="secondary" disabled={pending} onClick={() => start(async () => { await revokeSessionAction({ sessionId: id }); router.refresh(); })}>
          {t("auth.signOutDevice")}
        </Button>
      )}
    </li>
  );
}

export function SignOutOthers() {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button size="sm" variant="secondary" disabled={pending} onClick={() => start(async () => { await revokeOtherSessionsAction(); router.refresh(); })}>
      {t("auth.signOutOthers")}
    </Button>
  );
}
