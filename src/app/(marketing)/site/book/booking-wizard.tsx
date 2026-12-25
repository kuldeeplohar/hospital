"use client";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Checkbox, Field, Input, Select } from "@/shared/ui/form-controls";
import { publicConfirmAction, publicHoldAction, publicSlotsAction } from "../actions";

const todayIst = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

export function BookingWizard({ doctors, consentText }: { doctors: { id: string; name: string; specialization: string | null }[]; consentText: { en: string; hi: string } }) {
  const { t, locale } = useI18n();
  const [doctorId, setDoctorId] = useState(doctors[0]?.id ?? "");
  const [date, setDate] = useState(todayIst());
  const [slots, setSlots] = useState<string[] | null>(null);
  const [hold, setHold] = useState<{ token: string; startAt: string; expiresAt: string } | null>(null);
  const [form, setForm] = useState({ name: "", phone: "", ageYears: "", gender: "MALE", consent: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [done, setDone] = useState<{ reference: string; startAt: string; doctor: string } | null>(null);
  const [pending, start] = useTransition();
  const fmt = new Intl.DateTimeFormat(locale === "hi" ? "hi-IN" : "en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: true });
  const fmtFull = new Intl.DateTimeFormat(locale === "hi" ? "hi-IN" : "en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });

  useEffect(() => {
    if (!doctorId || hold) return;
    let cancel = false;
    void publicSlotsAction({ doctorId, date }).then((r) => { if (!cancel) setSlots(r.ok ? r.data : []); });
    return () => { cancel = true; };
  }, [doctorId, date, hold]);

  if (done) {
    return (
      <Alert tone="success" title={t("site.booked")} className="mt-6">
        <p>{done.doctor} — {fmtFull.format(new Date(done.startAt))}</p>
        <p>{t("site.reference")}: <strong>{done.reference}</strong></p>
        <p className="mt-2"><Link className="underline" href="/site">{t("common.back")}</Link></p>
      </Alert>
    );
  }

  return (
    <div className="mt-6 space-y-5">
      {message ? <Alert tone="danger">{message}</Alert> : null}
      {!hold ? (
        <>
          <Field id="b-doc" label={t("appt.doctor")}>
            <Select id="b-doc" value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>{doctors.map((d) => <option key={d.id} value={d.id}>{d.name}{d.specialization ? ` — ${d.specialization}` : ""}</option>)}</Select>
          </Field>
          <Field id="b-date" label={t("appt.date")}><Input id="b-date" type="date" min={todayIst()} value={date} onChange={(e) => setDate(e.target.value)} className="w-auto" /></Field>
          <div role="group" aria-label={t("appt.slot")} className="flex flex-wrap gap-2">
            {slots === null ? <p>{t("common.loading")}</p> : slots.length === 0 ? <p className="text-muted-foreground">{t("appt.noSlots")}</p> : slots.map((s) => (
              <Button key={s} variant="secondary" disabled={pending} onClick={() => start(async () => {
                setMessage(null);
                const r = await publicHoldAction({ doctorId, startAt: s });
                if (r.ok) setHold({ token: r.data.holdToken, startAt: s, expiresAt: r.data.expiresAt });
                else { setMessage(t(r.error.fieldErrors?.startAt?.[0] ?? r.error.message, r.error.params)); setSlots(null); setDate(date); }
              })}>{fmt.format(new Date(s))}</Button>
            ))}
          </div>
        </>
      ) : (
        <form className="space-y-3" onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            setErrors({}); setMessage(null);
            const r = await publicConfirmAction({ holdToken: hold.token, name: form.name, phone: form.phone, ageYears: form.ageYears, gender: form.gender, consent: form.consent } as never);
            if (r.ok) { setDone(r.data); return; }
            const fe = Object.fromEntries(Object.entries(r.error.fieldErrors ?? {}).map(([k, v]) => [k, t(v[0] ?? "")]));
            setErrors(fe);
            if (!Object.keys(fe).length) setMessage(t(r.error.message, r.error.params));
            if (r.error.code === "HOLD_EXPIRED" || r.error.code === "HOLD_NOT_FOUND" || r.error.code === "SLOT_TAKEN") { setHold(null); setSlots(null); }
          });
        }}>
          <Alert tone="info">{t("site.holding", { time: fmtFull.format(new Date(hold.startAt)) })}</Alert>
          <Field id="b-name" label={t("common.name")} error={errors.name} required><Input id="b-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="name" /></Field>
          <Field id="b-phone" label={t("common.phone")} error={errors.phone} required><Input id="b-phone" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} autoComplete="tel" /></Field>
          <Field id="b-age" label={t("patient.age")} error={errors.ageYears} required><Input id="b-age" inputMode="numeric" value={form.ageYears} onChange={(e) => setForm({ ...form, ageYears: e.target.value })} /></Field>
          <Field id="b-gender" label={t("patient.gender")}>
            <Select id="b-gender" value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>{(["MALE", "FEMALE", "OTHER"] as const).map((g) => <option key={g} value={g}>{t(`patient.genders.${g}`)}</option>)}</Select>
          </Field>
          <label className="flex items-start gap-2"><Checkbox checked={form.consent} onChange={(e) => setForm({ ...form, consent: e.target.checked })} className="mt-1" /><span className="text-sm">{locale === "hi" ? consentText.hi : consentText.en}</span></label>
          {errors.consent ? <p role="alert" className="text-sm text-danger">{errors.consent}</p> : null}
          <div className="flex gap-2">
            <Button type="submit" size="lg" disabled={pending}>{t("common.confirm")}</Button>
            <Button type="button" variant="ghost" onClick={() => { setHold(null); setSlots(null); }}>{t("common.back")}</Button>
          </div>
        </form>
      )}
    </div>
  );
}
