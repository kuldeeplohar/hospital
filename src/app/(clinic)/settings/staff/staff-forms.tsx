"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createStaffSchema, updateStaffSchema } from "@/modules/auth/schemas/staff.schemas";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Checkbox, Field, Input } from "@/shared/ui/form-controls";
import { useActionForm } from "@/shared/ui/use-action-form";
import { createStaffAction, updateStaffAction } from "../actions";

type Role = { id: string; name: string; key: string };

function RolePicker({ roles, value, onChange, error }: { roles: Role[]; value: string[]; onChange: (v: string[]) => void; error?: string }) {
  const { t } = useI18n();
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-semibold">{t("settings.roles")} <span className="text-danger">*</span></legend>
      <div className="flex flex-wrap gap-3">
        {roles.map((r) => (
          <label key={r.id} className="inline-flex min-h-11 items-center gap-2">
            <Checkbox checked={value.includes(r.id)} onChange={(e) => onChange(e.target.checked ? [...value, r.id] : value.filter((x) => x !== r.id))} />
            {r.name}
          </label>
        ))}
      </div>
      {error ? <p role="alert" className="mt-1 text-sm text-danger">{error}</p> : null}
    </fieldset>
  );
}

type CreateValues = { name: string; email: string; phone: string; password: string; roleIds: string[] };

export function StaffCreateForm({ roles }: { roles: Role[] }) {
  const { t } = useI18n();
  const router = useRouter();
  const [done, setDone] = useState(false);
  const { form, onSubmit, pending, formError, fieldError } = useActionForm<CreateValues, { id: string }>({
    schema: createStaffSchema,
    defaultValues: { name: "", email: "", phone: "", password: "", roleIds: [] },
    action: (v) => createStaffAction(v as never),
    onSuccess: (_d, f) => { setDone(true); f.reset(); router.refresh(); },
  });
  const inv = (name: keyof Omit<CreateValues, "roleIds">) => ({ id: `new-${name}`, "aria-invalid": !!fieldError(name), ...form.register(name) });
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-3 md:grid-cols-2">
      {formError ? <Alert tone="danger" className="md:col-span-2">{formError}</Alert> : null}
      {done ? <Alert tone="success" className="md:col-span-2">{t("settings.saved")}</Alert> : null}
      <Field id="new-name" label={t("common.name")} error={fieldError("name")} required><Input {...inv("name")} /></Field>
      <Field id="new-email" label={t("common.email")} error={fieldError("email")} required><Input type="email" {...inv("email")} /></Field>
      <Field id="new-phone" label={t("common.phone")} error={fieldError("phone")}><Input inputMode="tel" {...inv("phone")} /></Field>
      <Field id="new-password" label={t("auth.password")} error={fieldError("password")} required><Input type="password" autoComplete="new-password" {...inv("password")} /></Field>
      <div className="md:col-span-2">
        <RolePicker roles={roles} value={form.watch("roleIds")} onChange={(v) => form.setValue("roleIds", v, { shouldValidate: true })} error={fieldError("roleIds")} />
      </div>
      <div className="md:col-span-2"><Button type="submit" disabled={pending}>{pending ? t("common.saving") : t("settings.addStaff")}</Button></div>
    </form>
  );
}

type EditValues = { name: string; phone: string; roleIds: string[]; active: boolean; reason: string };

export function StaffEditRow({ staff, roles }: { staff: { id: string; version: number; name: string; phone: string; active: boolean; roleIds: string[] }; roles: Role[] }) {
  const { t } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { form, onSubmit, pending, formError, fieldError } = useActionForm<EditValues, { version: number }>({
    schema: updateStaffSchema.omit({ staffId: true, version: true }),
    defaultValues: { name: staff.name, phone: staff.phone, roleIds: staff.roleIds, active: staff.active, reason: "" },
    action: (v) => updateStaffAction({ ...v, staffId: staff.id, version: staff.version } as never),
    onSuccess: () => { setOpen(false); router.refresh(); },
  });
  if (!open) return <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>{t("common.edit")}</Button>;
  return (
    <form onSubmit={onSubmit} noValidate className="grid min-w-72 gap-2">
      {formError ? <Alert tone="danger">{formError}</Alert> : null}
      <Field id={`n-${staff.id}`} label={t("common.name")} error={fieldError("name")}><Input id={`n-${staff.id}`} {...form.register("name")} /></Field>
      <Field id={`p-${staff.id}`} label={t("common.phone")} error={fieldError("phone")}><Input id={`p-${staff.id}`} {...form.register("phone")} /></Field>
      <RolePicker roles={roles} value={form.watch("roleIds")} onChange={(v) => form.setValue("roleIds", v)} error={fieldError("roleIds")} />
      <label className="inline-flex min-h-11 items-center gap-2"><Checkbox {...form.register("active")} />{t("common.active")}</label>
      <Field id={`r-${staff.id}`} label={t("common.reason")} error={fieldError("reason")}><Input id={`r-${staff.id}`} {...form.register("reason")} /></Field>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>{t("common.save")}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>{t("common.cancel")}</Button>
      </div>
    </form>
  );
}
