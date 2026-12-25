"use client";
import { useEffect, useState } from "react";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/form-controls";
import { slotsAction } from "../doctors/actions";

function todayIst(): string {
  return new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
}

export function SlotPicker({ doctorId, onPick, selected }: { doctorId: string; onPick: (startAtIso: string) => void; selected?: string }) {
  const { t, locale } = useI18n();
  const [date, setDate] = useState(todayIst());
  const [slots, setSlots] = useState<{ startAt: string; available: boolean }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void slotsAction({ doctorId, date }).then((r) => {
      if (cancelled) return;
      if (r.ok) { setSlots(r.data); setError(null); }
      else { setSlots([]); setError(t(r.error.message)); }
    });
    return () => { cancelled = true; };
  }, [doctorId, date, t]);
  const fmt = new Intl.DateTimeFormat(locale === "hi" ? "hi-IN" : "en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: true });
  return (
    <div>
      <label className="mb-1 block text-sm font-semibold" htmlFor={`d-${doctorId}`}>{t("appt.date")}</label>
      <Input id={`d-${doctorId}`} type="date" value={date} min={todayIst()} onChange={(e) => setDate(e.target.value)} className="mb-2 w-auto" />
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      {slots === null ? <p className="text-sm text-muted-foreground">{t("common.loading")}</p> : slots.filter((s) => s.available).length === 0 ? <p className="text-sm text-muted-foreground">{t("appt.noSlots")}</p> : (
        <div role="group" aria-label={t("appt.slot")} className="flex flex-wrap gap-2">
          {slots.filter((s) => s.available).map((s) => (
            <Button key={s.startAt} type="button" size="sm" variant={selected === s.startAt ? "primary" : "secondary"} onClick={() => onPick(s.startAt)} aria-pressed={selected === s.startAt}>
              {fmt.format(new Date(s.startAt))}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
