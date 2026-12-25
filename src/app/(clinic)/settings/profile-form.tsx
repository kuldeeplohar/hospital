"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { settingSchemas } from "@/modules/core/domain/settings";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Field, Input, Textarea } from "@/shared/ui/form-controls";
import { useActionForm } from "@/shared/ui/use-action-form";
import { saveProfileAction } from "./actions";

type Values = { displayName: string; address: string; phone: string; email: string; mapUrl: string; timings: string; gstin: string; stateCode: string };

export function ProfileForm({ initial, version, canManage }: { initial: Values; version: number; canManage: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const [saved, setSaved] = useState(false);
  const { form, onSubmit, pending, formError, fieldError } = useActionForm<Values, { version: number }>({
    schema: settingSchemas["clinic.profile"],
    defaultValues: initial,
    action: (v) => saveProfileAction({ version, value: v as never }),
    onSuccess: () => { setSaved(true); router.refresh(); },
  });
  const inv = (name: keyof Values) => ({ id: name, disabled: !canManage, "aria-invalid": !!fieldError(name), ...form.register(name) });
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-3 md:grid-cols-2">
      {formError ? <Alert tone="danger" className="md:col-span-2">{formError}</Alert> : null}
      {saved ? <Alert tone="success" className="md:col-span-2">{t("settings.saved")}</Alert> : null}
      <Field id="displayName" label={t("settings.displayName")} error={fieldError("displayName")} required><Input {...inv("displayName")} /></Field>
      <Field id="phone" label={t("common.phone")} error={fieldError("phone")}><Input inputMode="tel" {...inv("phone")} /></Field>
      <Field id="email" label={t("common.email")} error={fieldError("email")}><Input type="email" {...inv("email")} /></Field>
      <Field id="mapUrl" label={t("settings.mapUrl")} error={fieldError("mapUrl")}><Input type="url" {...inv("mapUrl")} /></Field>
      <Field id="gstin" label={t("settings.gstin")} error={fieldError("gstin")}><Input autoCapitalize="characters" {...inv("gstin")} /></Field>
      <Field id="stateCode" label={t("settings.stateCode")} error={fieldError("stateCode")}><Input inputMode="numeric" maxLength={2} {...inv("stateCode")} /></Field>
      <Field id="address" label={t("settings.address")} error={fieldError("address")} className="md:col-span-2"><Textarea {...inv("address")} maxLength={300} /></Field>
      <Field id="timings" label={t("settings.timings")} error={fieldError("timings")} className="md:col-span-2"><Input {...inv("timings")} maxLength={300} /></Field>
      {canManage ? <div className="md:col-span-2"><Button type="submit" disabled={pending}>{pending ? t("common.saving") : t("common.save")}</Button></div> : null}
    </form>
  );
}
