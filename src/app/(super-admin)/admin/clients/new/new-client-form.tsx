"use client";
import { useRouter } from "next/navigation";
import { createClientSchema } from "@/modules/platform/schemas/client.schemas";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Field, Input, Select } from "@/shared/ui/form-controls";
import { useActionForm } from "@/shared/ui/use-action-form";
import { createClientAction } from "../../actions";

type Values = { name: string; slug: string; type: "SMALL_CLINIC" | "LARGE_CLINIC" | "HOSPITAL"; renewalDate: string; ownerName: string; ownerEmail: string; ownerPassword: string };

export function NewClientForm({ rootHostname }: { rootHostname: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const { form, onSubmit, pending, formError, fieldError } = useActionForm<Values, { id: string }>({
    schema: createClientSchema,
    defaultValues: { name: "", slug: "", type: "SMALL_CLINIC", renewalDate: "", ownerName: "", ownerEmail: "", ownerPassword: "" },
    action: (v) => createClientAction(v),
    onSuccess: (d) => router.push(`/admin/clients/${d.id}`),
  });
  const slug = form.watch("slug");
  const f = (name: keyof Values, label: string, input: React.ReactNode, required = true, hint?: string) => (
    <Field id={name} label={label} error={fieldError(name)} required={required} hint={hint}>{input}</Field>
  );
  const inv = (name: keyof Values) => ({ id: name, "aria-invalid": !!fieldError(name), ...form.register(name) });
  return (
    <form onSubmit={onSubmit} noValidate className="grid max-w-2xl gap-4 sm:grid-cols-2">
      {formError ? <Alert tone="danger" className="sm:col-span-2">{formError}</Alert> : null}
      {f("name", t("common.name"), <Input {...inv("name")} />)}
      {f("slug", t("admin.slug"), <Input {...inv("slug")} autoCapitalize="none" />, true, slug ? `${slug}.${rootHostname}` : undefined)}
      {f("type", t("admin.type"), (
        <Select {...inv("type")}>
          <option value="SMALL_CLINIC">{t("clientTypes.SMALL_CLINIC")}</option>
          <option value="LARGE_CLINIC">{t("clientTypes.LARGE_CLINIC")}</option>
          <option value="HOSPITAL">{t("clientTypes.HOSPITAL")}</option>
        </Select>
      ))}
      {f("renewalDate", t("admin.renewalDate"), <Input type="date" {...inv("renewalDate")} />, false)}
      {f("ownerName", t("admin.ownerName"), <Input {...inv("ownerName")} />)}
      {f("ownerEmail", t("admin.ownerEmail"), <Input type="email" {...inv("ownerEmail")} />)}
      {f("ownerPassword", t("admin.ownerPassword"), <Input type="password" autoComplete="new-password" {...inv("ownerPassword")} />)}
      <div className="sm:col-span-2"><Button type="submit" disabled={pending}>{pending ? t("common.saving") : t("common.create")}</Button></div>
    </form>
  );
}
