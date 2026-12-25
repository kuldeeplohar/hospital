"use client";
import { useRouter } from "next/navigation";
import { serviceItemSchema, taxRateSchema } from "@/modules/billing/schemas/billing.schemas";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Checkbox, Field, Input, Select } from "@/shared/ui/form-controls";
import { useActionForm } from "@/shared/ui/use-action-form";
import { createTaxRateAction, saveServiceItemAction } from "../../billing/actions";

const CATEGORIES = ["CONSULTATION", "PROCEDURE", "LAB", "RADIOLOGY", "PHARMACY", "OT", "BED", "NURSING", "OTHER"] as const;
type SV = { code: string; name: string; category: (typeof CATEGORIES)[number]; price: string; hsnSac: string; taxRateId: string; taxExempt: boolean; active: boolean };

export function ServiceForm({ rates }: { rates: { id: string; name: string }[] }) {
  const { t } = useI18n();
  const router = useRouter();
  const { form, onSubmit, pending, formError, fieldError } = useActionForm<SV, { id: string }>({
    schema: serviceItemSchema.omit({ serviceItemId: true, version: true }),
    defaultValues: { code: "", name: "", category: "PROCEDURE", price: "", hsnSac: "", taxRateId: "", taxExempt: true, active: true },
    action: (v) => saveServiceItemAction(v as never),
    onSuccess: (_d, f) => { f.reset(); router.refresh(); },
  });
  const inv = (n: keyof SV) => ({ id: `sv-${n}`, "aria-invalid": !!fieldError(n), ...form.register(n) });
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
      {formError ? <Alert tone="danger" className="sm:col-span-3 lg:col-span-6">{formError}</Alert> : null}
      <Field id="sv-code" label={t("bill.code")} error={fieldError("code")} required><Input {...inv("code")} /></Field>
      <Field id="sv-name" label={t("common.name")} error={fieldError("name")} required className="lg:col-span-2"><Input {...inv("name")} /></Field>
      <Field id="sv-category" label={t("patient.kind")} error={fieldError("category")}><Select {...inv("category")}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
      <Field id="sv-price" label={t("bill.price")} error={fieldError("price")} required><Input inputMode="decimal" {...inv("price")} /></Field>
      <Field id="sv-hsnSac" label={t("bill.hsnSac")} error={fieldError("hsnSac")}><Input inputMode="numeric" {...inv("hsnSac")} /></Field>
      <Field id="sv-taxRateId" label={t("bill.taxRate")} error={fieldError("taxRateId")}><Select {...inv("taxRateId")}><option value="">—</option>{rates.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select></Field>
      <label className="inline-flex min-h-11 items-center gap-2 self-end"><Checkbox {...form.register("taxExempt")} />{t("bill.taxExempt")}</label>
      <label className="inline-flex min-h-11 items-center gap-2 self-end"><Checkbox {...form.register("active")} />{t("common.active")}</label>
      <div className="flex items-end"><Button type="submit" disabled={pending}>{t("common.add")}</Button></div>
    </form>
  );
}

export function TaxRateForm() {
  const { t } = useI18n();
  const router = useRouter();
  const { form, onSubmit, pending, formError, fieldError } = useActionForm<{ name: string; ratePercent: string }, { id: string }>({
    schema: taxRateSchema,
    defaultValues: { name: "", ratePercent: "" },
    action: (v) => createTaxRateAction(v as never),
    onSuccess: (_d, f) => { f.reset(); router.refresh(); },
  });
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-wrap items-end gap-2">
      {formError ? <Alert tone="danger" className="w-full">{formError}</Alert> : null}
      <Field id="tr-name" label={t("common.name")} error={fieldError("name")} required><Input id="tr-name" {...form.register("name")} /></Field>
      <Field id="tr-rate" label={t("bill.ratePercent")} error={fieldError("ratePercent")} required><Input id="tr-rate" inputMode="decimal" className="w-24" {...form.register("ratePercent")} /></Field>
      <Button type="submit" disabled={pending}>{t("bill.addRate")}</Button>
    </form>
  );
}
