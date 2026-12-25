"use client";
import { vitalsSchema } from "@/modules/opd/schemas/opd.schemas";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Field, Input } from "@/shared/ui/form-controls";
import { useRouter } from "next/navigation";
import { useActionForm } from "@/shared/ui/use-action-form";
import { recordVitalsAction } from "../appointments/actions";

const FIELDS = ["systolic", "diastolic", "pulse", "spo2", "temperatureC", "respRate", "weightKg", "heightCm", "bloodSugar", "painScore"] as const;
type Values = Record<(typeof FIELDS)[number], string>;

export function VitalsForm({ patientId, encounterId, onDone }: { patientId: string; encounterId?: string; onDone?: () => void }) {
  const { t } = useI18n();
  const router = useRouter();
  const { form, onSubmit, pending, formError, fieldError, warningDialog } = useActionForm<Values, { id: string }>({
    schema: vitalsSchema.omit({ patientId: true, encounterId: true, acknowledgedWarnings: true, recordedAt: true }),
    defaultValues: Object.fromEntries(FIELDS.map((f) => [f, ""])) as Values,
    action: (v) => recordVitalsAction({ ...(v as object), patientId, encounterId } as never),
    onSuccess: () => (onDone ? onDone() : router.refresh()),
  });
  return (
    <form onSubmit={onSubmit} noValidate className="grid grid-cols-2 gap-2 sm:grid-cols-5">
      {formError ? <Alert tone="danger" className="col-span-2 sm:col-span-5">{formError}</Alert> : null}
      {FIELDS.map((f) => (
        <Field key={f} id={`vt-${encounterId}-${f}`} label={t(`opd.vitals.${f}`)} error={fieldError(f)}>
          <Input id={`vt-${encounterId}-${f}`} inputMode="decimal" aria-invalid={!!fieldError(f)} {...form.register(f)} />
        </Field>
      ))}
      <div className="col-span-2 sm:col-span-5"><Button type="submit" disabled={pending}>{pending ? t("common.saving") : t("common.save")}</Button></div>
      {warningDialog}
    </form>
  );
}
