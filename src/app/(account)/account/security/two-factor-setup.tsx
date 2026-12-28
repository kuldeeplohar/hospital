"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { enableTwoFactorSchema, totpSchema } from "@/modules/auth/schemas/login.schemas";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Field, Input } from "@/shared/ui/form-controls";
import { useActionForm } from "@/shared/ui/use-action-form";
import { confirmTwoFactorAction, startTwoFactorAction } from "../actions";

export function TwoFactorSetup() {
  const { t } = useI18n();
  const router = useRouter();
  const [setup, setSetup] = useState<{ qrSvg: string; secret: string; backupCodes: string[] } | null>(null);
  const start = useActionForm<{ password: string }, { qrSvg: string; secret: string; backupCodes: string[] }>({
    schema: enableTwoFactorSchema,
    defaultValues: { password: "" },
    action: (v) => startTwoFactorAction(v),
    onSuccess: (d) => setSetup(d),
  });
  const confirm = useActionForm<{ code: string }, { done: true; redirectTo: string }>({
    schema: totpSchema,
    defaultValues: { code: "" },
    action: (v) => confirmTwoFactorAction(v),
    onSuccess: (d) => router.replace(d.redirectTo),
  });
  if (!setup) {
    return (
      <form onSubmit={start.onSubmit} noValidate className="grid max-w-md gap-3">
        <p>{t("auth.setupTwoFactorBody")}</p>
        {start.formError ? <Alert tone="danger">{start.formError}</Alert> : null}
        <Field id="password" label={t("auth.currentPasswordToStart")} error={start.fieldError("password")} required>
          <Input id="password" type="password" autoComplete="current-password" aria-invalid={!!start.fieldError("password")} {...start.form.register("password")} />
        </Field>
        <Button type="submit" disabled={start.pending}>{t("auth.start")}</Button>
      </form>
    );
  }
  return (
    <div className="grid max-w-md gap-4">
      <p>{t("auth.setupTwoFactorBody")}</p>
      {/* QR is generated on our server as SVG from the otpauth URI. */}
      <div className="w-56 rounded-md border border-border bg-white p-2" aria-hidden dangerouslySetInnerHTML={{ __html: setup.qrSvg }} />
      <p className="text-sm">{t("auth.secretKey")}: <code className="break-all font-mono">{setup.secret}</code></p>
      <div>
        <p className="font-semibold">{t("auth.backupCodes")}</p>
        <p className="text-sm text-muted-foreground">{t("auth.backupCodesHelp")}</p>
        <ul className="mt-2 grid grid-cols-2 gap-1 font-mono text-sm">{setup.backupCodes.map((c) => <li key={c}>{c}</li>)}</ul>
      </div>
      <form onSubmit={confirm.onSubmit} noValidate className="grid gap-3">
        {confirm.formError ? <Alert tone="danger">{confirm.formError}</Alert> : null}
        <Field id="code" label={t("auth.twoFactorCode")} error={confirm.fieldError("code")} required>
          <Input id="code" inputMode="numeric" autoComplete="one-time-code" aria-invalid={!!confirm.fieldError("code")} {...confirm.form.register("code")} />
        </Field>
        <Button type="submit" disabled={confirm.pending}>{t("auth.verify")}</Button>
      </form>
    </div>
  );
}
