"use client";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";

export default function ClinicError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { t } = useI18n();
  return (
    <div role="alert" className="mx-auto max-w-lg rounded-md border border-dashed border-border bg-surface p-8 text-center">
      <h2 className="text-lg font-semibold">{t("states.errorTitle")}</h2>
      <p className="mt-2 text-muted-foreground">{t("states.errorBody", { requestId: error.digest ?? "-" })}</p>
      <Button className="mt-4" onClick={reset}>{t("common.retry")}</Button>
    </div>
  );
}
