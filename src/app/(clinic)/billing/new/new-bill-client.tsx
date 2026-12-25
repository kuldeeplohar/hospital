"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { PatientPicker } from "@/modules/patients/components/patient-picker";
import { useI18n } from "@/shared/i18n/client";
import { Alert } from "@/shared/ui/display";
import { newIdempotencyKey } from "@/shared/ui/use-action-form";
import { searchPatientsAction } from "../../patients/actions";
import { createInvoiceAction } from "../actions";

export function NewBillClient() {
  const { t } = useI18n();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  return (
    <div className="max-w-xl space-y-2">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <PatientPicker autoFocus search={(i) => searchPatientsAction(i as never)} onPick={(p) => start(async () => {
        const r = await createInvoiceAction({ patientId: p.id, idempotencyKey: newIdempotencyKey() });
        if (r.ok) router.push(`/billing/${r.data.id}`); else setError(t(r.error.message));
      })} />
    </div>
  );
}
