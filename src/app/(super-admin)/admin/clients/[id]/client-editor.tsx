"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { updateClientSchema } from "@/modules/platform/schemas/client.schemas";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert, Badge, Section } from "@/shared/ui/display";
import { Field, Input, Select, Textarea } from "@/shared/ui/form-controls";
import { useActionForm } from "@/shared/ui/use-action-form";
import { setModuleAction, updateClientAction } from "../../actions";

interface ModuleRow { key: string; number: number; nameKey: string; enabled: boolean; alwaysOn: boolean }
type Values = { name: string; type: "SMALL_CLINIC" | "LARGE_CLINIC" | "HOSPITAL"; plan: string; renewalDate: string; noticeDays: number; status: "ACTIVE" | "READ_ONLY" | "SUSPENDED"; reason: string };

export function ClientEditor({ client, modules }: {
  client: { id: string; version: number; name: string; type: Values["type"]; plan: string; renewalDate: string | null; noticeDays: number; status: string };
  modules: ModuleRow[];
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [saved, setSaved] = useState(false);
  const { form, onSubmit, pending, formError, fieldError } = useActionForm<Values, { version: number }>({
    schema: updateClientSchema.omit({ clientId: true, version: true }),
    defaultValues: {
      name: client.name, type: client.type, plan: client.plan, renewalDate: client.renewalDate ?? "", noticeDays: client.noticeDays,
      status: (client.status === "NOTICE" ? "ACTIVE" : client.status) as Values["status"], reason: "",
    },
    action: (v) => updateClientAction({ ...v, clientId: client.id, version: client.version }),
    onSuccess: () => { setSaved(true); router.refresh(); },
  });
  const inv = (name: keyof Values) => ({ id: name, "aria-invalid": !!fieldError(name), ...form.register(name) });
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Section title={t("common.edit")}>
        <form onSubmit={onSubmit} noValidate className="grid gap-3">
          {formError ? <Alert tone="danger">{formError}</Alert> : null}
          {saved ? <Alert tone="success">{t("settings.saved")}</Alert> : null}
          <Field id="name" label={t("common.name")} error={fieldError("name")} required><Input {...inv("name")} /></Field>
          <Field id="type" label={t("admin.type")} error={fieldError("type")} hint={t("admin.typeChangeNote")}>
            <Select {...inv("type")}>
              <option value="SMALL_CLINIC">{t("clientTypes.SMALL_CLINIC")}</option>
              <option value="LARGE_CLINIC">{t("clientTypes.LARGE_CLINIC")}</option>
              <option value="HOSPITAL">{t("clientTypes.HOSPITAL")}</option>
            </Select>
          </Field>
          <Field id="plan" label={t("admin.plan")} error={fieldError("plan")}><Input {...inv("plan")} /></Field>
          <Field id="renewalDate" label={t("admin.renewalDate")} error={fieldError("renewalDate")}><Input type="date" {...inv("renewalDate")} /></Field>
          <Field id="noticeDays" label={t("admin.noticeDays")} error={fieldError("noticeDays")}><Input type="number" inputMode="numeric" {...inv("noticeDays")} /></Field>
          <Field id="status" label={t("admin.clientStatus")} error={fieldError("status")}>
            <Select {...inv("status")}>
              <option value="ACTIVE">{t("status.ACTIVE")}</option>
              <option value="READ_ONLY">{t("status.READ_ONLY")}</option>
              <option value="SUSPENDED">{t("status.SUSPENDED")}</option>
            </Select>
          </Field>
          <Field id="reason" label={t("common.reason")} error={fieldError("reason")} required><Textarea {...inv("reason")} maxLength={500} /></Field>
          <Button type="submit" disabled={pending}>{pending ? t("common.saving") : t("common.save")}</Button>
        </form>
      </Section>
      <Section title={t("admin.modules")}>
        <ul className="divide-y divide-border">
          {modules.map((m) => <ModuleToggle key={m.key} clientId={client.id} row={m} />)}
        </ul>
      </Section>
    </div>
  );
}

function ModuleToggle({ clientId, row }: { clientId: string; row: ModuleRow }) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-2">
      <div className="min-w-0">
        <span className="mr-2 text-sm text-muted-foreground tabular-nums">{row.number}.</span>
        <span className="font-medium">{t(row.nameKey)}</span>
        {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      </div>
      <div className="flex items-center gap-2">
        <Badge tone={row.enabled ? "success" : "neutral"}>{row.enabled ? t("common.enabled") : t("common.disabled")}</Badge>
        <Button
          type="button" size="sm" variant="secondary" disabled={pending || row.alwaysOn}
          onClick={() => start(async () => {
            setError(null);
            const r = await setModuleAction({ clientId, moduleKey: row.key, enabled: !row.enabled });
            if (!r.ok) setError(t(r.error.fieldErrors?.enabled?.[0] ?? r.error.message, r.error.params));
            router.refresh();
          })}
        >
          {row.enabled ? t("common.disabled") : t("common.enabled")}
        </Button>
      </div>
    </li>
  );
}
