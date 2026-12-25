"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { changeAppointmentStatusAction, checkInAction, rescheduleAppointmentAction } from "./actions";
import { SlotPicker } from "./slot-picker";

export function AppointmentActions({ appt, perms }: { appt: { id: string; version: number; status: string; doctorId: string; isToday: boolean }; perms: { update: boolean; cancel: boolean; checkIn: boolean } }) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [reschedule, setReschedule] = useState(false);
  const run = (fn: () => Promise<{ ok: boolean; error?: { message: string; params?: Record<string, string | number> } }>) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (!r.ok && r.error) setError(t(r.error.message, r.error.params));
      router.refresh();
    });
  const open = ["BOOKED", "CONFIRMED"].includes(appt.status);
  return (
    <div className="flex flex-wrap gap-1">
      {appt.status === "BOOKED" && perms.update ? <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => changeAppointmentStatusAction({ appointmentId: appt.id, version: appt.version, to: "CONFIRMED" }))}>{t("appt.confirm")}</Button> : null}
      {open && appt.isToday && perms.checkIn ? <Button size="sm" disabled={pending} onClick={() => run(() => checkInAction({ appointmentId: appt.id, version: appt.version }))}>{t("appt.checkIn")}</Button> : null}
      {open && perms.update ? <Button size="sm" variant="secondary" disabled={pending} onClick={() => setReschedule((x) => !x)}>{t("appt.reschedule")}</Button> : null}
      {open && perms.update ? <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => changeAppointmentStatusAction({ appointmentId: appt.id, version: appt.version, to: "NO_SHOW" }))}>{t("appt.noShow")}</Button> : null}
      {open && perms.cancel ? (
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => {
          const reason = window.prompt(t("common.reason"));
          if (reason) run(() => changeAppointmentStatusAction({ appointmentId: appt.id, version: appt.version, to: "CANCELLED", reason }));
        }}>{t("appt.cancel")}</Button>
      ) : null}
      {error ? <p role="alert" className="w-full text-sm text-danger">{error}</p> : null}
      {reschedule ? (
        <div className="w-full rounded-md border border-border p-2">
          <SlotPicker doctorId={appt.doctorId} onPick={(startAt) => {
            const reason = window.prompt(t("common.reason"));
            if (!reason) return;
            run(() => rescheduleAppointmentAction({ appointmentId: appt.id, version: appt.version, startAt, reason, acknowledgedWarnings: [] } as never));
            setReschedule(false);
          }} />
        </div>
      ) : null}
    </div>
  );
}
