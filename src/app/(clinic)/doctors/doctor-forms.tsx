"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { doctorSchema, holidaySchema, leaveFormSchema } from "@/modules/schedule/schemas/schedule.schemas";
import type { Doctor } from "@/modules/schedule/domain/types";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Checkbox, Field, Input, Select, Textarea } from "@/shared/ui/form-controls";
import { useActionForm } from "@/shared/ui/use-action-form";
import { addHolidayAction, addLeaveAction, addShiftAction, cancelLeaveAction, removeShiftAction, saveDoctorAction } from "./actions";

type DoctorValues = {
  name: string; departmentId: string; qualification: string; specialization: string; registrationNo: string; room: string; bio: string;
  consultationFee: string; followUpFee: string; defaultSlotMinutes: string; bookingWindowDays: string; showOnWebsite: boolean; active: boolean;
};

const paiseToRupees = (p: number) => (p / 100).toFixed(2).replace(/\.00$/, "");

export function DoctorForm({ doctor, departments }: { doctor?: Doctor; departments: { id: string; name: string }[] }) {
  const { t } = useI18n();
  const router = useRouter();
  const [saved, setSaved] = useState(false);
  const { form, onSubmit, pending, formError, fieldError } = useActionForm<DoctorValues, { id: string }>({
    schema: doctorSchema.omit({ doctorId: true, version: true, staffId: true }),
    defaultValues: {
      name: doctor?.name ?? "", departmentId: doctor?.departmentId ?? "", qualification: doctor?.qualification ?? "", specialization: doctor?.specialization ?? "",
      registrationNo: doctor?.registrationNo ?? "", room: doctor?.room ?? "", bio: doctor?.bio ?? "",
      consultationFee: doctor ? paiseToRupees(doctor.consultationFeePaise) : "", followUpFee: doctor ? paiseToRupees(doctor.followUpFeePaise) : "0",
      defaultSlotMinutes: String(doctor?.defaultSlotMinutes ?? 15), bookingWindowDays: String(doctor?.bookingWindowDays ?? 30),
      showOnWebsite: doctor?.showOnWebsite ?? true, active: doctor?.active ?? true,
    },
    action: (v) => saveDoctorAction({ ...(v as object), doctorId: doctor?.id, version: doctor?.version } as never),
    onSuccess: (d, f) => { setSaved(true); if (!doctor) { f.reset(); router.push(`/doctors/${d.id}`); } else router.refresh(); },
  });
  const inv = (n: keyof DoctorValues) => ({ id: `doc-${n}`, "aria-invalid": !!fieldError(n), ...form.register(n) });
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {formError ? <Alert tone="danger" className="sm:col-span-2 lg:col-span-3">{formError}</Alert> : null}
      {saved && doctor ? <Alert tone="success" className="sm:col-span-2 lg:col-span-3">{t("settings.saved")}</Alert> : null}
      <Field id="doc-name" label={t("common.name")} error={fieldError("name")} required><Input {...inv("name")} /></Field>
      <Field id="doc-departmentId" label="Department" error={fieldError("departmentId")}>
        <Select {...inv("departmentId")}><option value="">—</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>
      </Field>
      <Field id="doc-qualification" label={t("doctor.qualification")} error={fieldError("qualification")}><Input {...inv("qualification")} /></Field>
      <Field id="doc-specialization" label={t("doctor.specialization")} error={fieldError("specialization")}><Input {...inv("specialization")} /></Field>
      <Field id="doc-registrationNo" label={t("doctor.registrationNo")} error={fieldError("registrationNo")}><Input {...inv("registrationNo")} /></Field>
      <Field id="doc-room" label={t("doctor.room")} error={fieldError("room")}><Input {...inv("room")} /></Field>
      <Field id="doc-consultationFee" label={t("doctor.fee")} error={fieldError("consultationFee")} required><Input inputMode="decimal" {...inv("consultationFee")} /></Field>
      <Field id="doc-followUpFee" label={t("doctor.followUpFee")} error={fieldError("followUpFee")}><Input inputMode="decimal" {...inv("followUpFee")} /></Field>
      <Field id="doc-defaultSlotMinutes" label={t("doctor.slotMinutes")} error={fieldError("defaultSlotMinutes")}><Input inputMode="numeric" {...inv("defaultSlotMinutes")} /></Field>
      <Field id="doc-bookingWindowDays" label={t("doctor.bookingWindow")} error={fieldError("bookingWindowDays")}><Input inputMode="numeric" {...inv("bookingWindowDays")} /></Field>
      <Field id="doc-bio" label={t("doctor.bio")} error={fieldError("bio")} className="sm:col-span-2"><Textarea maxLength={1000} {...inv("bio")} /></Field>
      <div className="flex flex-col justify-end gap-1">
        <label className="inline-flex min-h-11 items-center gap-2"><Checkbox {...form.register("showOnWebsite")} />{t("doctor.showOnWebsite")}</label>
        <label className="inline-flex min-h-11 items-center gap-2"><Checkbox {...form.register("active")} />{t("common.active")}</label>
      </div>
      <div className="sm:col-span-2 lg:col-span-3"><Button type="submit" disabled={pending}>{pending ? t("common.saving") : t("common.save")}</Button></div>
    </form>
  );
}

export function ShiftForm({ doctorId, defaultSlot }: { doctorId: string; defaultSlot: number }) {
  const { t } = useI18n();
  const router = useRouter();
  const [v, setV] = useState({ weekday: "1", start: "09:00", end: "13:00", slotMinutes: String(defaultSlot), breakStart: "", breakEnd: "" });
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const err = (k: string) => (errors[k]?.[0] ? t(errors[k]![0]!) : undefined);
  return (
    <form className="grid gap-2 sm:grid-cols-3 lg:grid-cols-7" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        setErrors({}); setMsg(null);
        const r = await addShiftAction({ doctorId, weekday: Number(v.weekday), start: v.start, end: v.end, slotMinutes: Number(v.slotMinutes), breaks: v.breakStart && v.breakEnd ? [{ start: v.breakStart, end: v.breakEnd }] : [] } as never);
        if (!r.ok) { setErrors(r.error.fieldErrors ?? {}); setMsg(t(r.error.message)); } else router.refresh();
      });
    }}>
      {msg ? <Alert tone="danger" className="sm:col-span-3 lg:col-span-7">{msg}</Alert> : null}
      <Field id="sh-weekday" label={t("doctor.weekday")} error={err("weekday")}>
        <Select id="sh-weekday" value={v.weekday} onChange={(e) => setV({ ...v, weekday: e.target.value })}>{[1, 2, 3, 4, 5, 6, 0].map((d) => <option key={d} value={d}>{t(`doctor.days.${d}`)}</option>)}</Select>
      </Field>
      <Field id="sh-start" label={t("doctor.start")} error={err("start")}><Input id="sh-start" type="time" value={v.start} onChange={(e) => setV({ ...v, start: e.target.value })} /></Field>
      <Field id="sh-end" label={t("doctor.end")} error={err("end")}><Input id="sh-end" type="time" value={v.end} onChange={(e) => setV({ ...v, end: e.target.value })} /></Field>
      <Field id="sh-slot" label={t("doctor.slotMinutes")} error={err("slotMinutes")}><Input id="sh-slot" inputMode="numeric" value={v.slotMinutes} onChange={(e) => setV({ ...v, slotMinutes: e.target.value })} /></Field>
      <Field id="sh-bs" label={t("doctor.breakStart")} error={err("breaks")}><Input id="sh-bs" type="time" value={v.breakStart} onChange={(e) => setV({ ...v, breakStart: e.target.value })} /></Field>
      <Field id="sh-be" label={t("doctor.breakEnd")}><Input id="sh-be" type="time" value={v.breakEnd} onChange={(e) => setV({ ...v, breakEnd: e.target.value })} /></Field>
      <div className="flex items-end"><Button type="submit" disabled={pending}>{t("doctor.addShift")}</Button></div>
    </form>
  );
}

export function RemoveShift({ shiftId }: { shiftId: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button size="sm" variant="ghost" disabled={pending} onClick={() => {
      const reason = window.prompt(t("common.reason"));
      if (!reason) return;
      start(async () => { await removeShiftAction({ shiftId, reason }); router.refresh(); });
    }}>{t("doctor.remove")}</Button>
  );
}

export function LeaveForm({ doctorId }: { doctorId: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [affected, setAffected] = useState<number | null>(null);
  const { form, onSubmit, pending, formError, fieldError, warningDialog } = useActionForm<{ startDate: string; endDate: string; reason: string }, { affected: number }>({
    schema: leaveFormSchema,
    defaultValues: { startDate: "", endDate: "", reason: "" },
    action: (v) => addLeaveAction({ ...v, doctorId } as never),
    onSuccess: (d, f) => { setAffected(d.affected); f.reset(); router.refresh(); },
  });
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-2 sm:grid-cols-4">
      {formError ? <Alert tone="danger" className="sm:col-span-4">{formError}</Alert> : null}
      {affected ? <Alert tone="warning" className="sm:col-span-4">{t("w.schedule.leaveHasBookings", { count: affected })}</Alert> : null}
      <Field id="lv-start" label={t("doctor.from")} error={fieldError("startDate")} required><Input id="lv-start" type="date" {...form.register("startDate")} /></Field>
      <Field id="lv-end" label={t("doctor.to")} error={fieldError("endDate")} required><Input id="lv-end" type="date" {...form.register("endDate")} /></Field>
      <Field id="lv-reason" label={t("common.reason")} error={fieldError("reason")}><Input id="lv-reason" {...form.register("reason")} /></Field>
      <div className="flex items-end"><Button type="submit" disabled={pending}>{t("doctor.addLeave")}</Button></div>
      {warningDialog}
    </form>
  );
}

export function CancelLeave({ leaveId, doctorId }: { leaveId: string; doctorId: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  return <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => { await cancelLeaveAction({ leaveId, doctorId }); router.refresh(); })}>{t("doctor.remove")}</Button>;
}

export function HolidayForm() {
  const { t } = useI18n();
  const router = useRouter();
  const { form, onSubmit, pending, formError, fieldError } = useActionForm<{ date: string; name: string }, { ok: boolean }>({
    schema: holidaySchema,
    defaultValues: { date: "", name: "" },
    action: (v) => addHolidayAction(v),
    onSuccess: (_d, f) => { f.reset(); router.refresh(); },
  });
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-2 sm:grid-cols-3">
      {formError ? <Alert tone="danger" className="sm:col-span-3">{formError}</Alert> : null}
      <Field id="hol-date" label={t("common.date")} error={fieldError("date")} required><Input id="hol-date" type="date" {...form.register("date")} /></Field>
      <Field id="hol-name" label={t("doctor.holidayName")} error={fieldError("name")} required><Input id="hol-name" {...form.register("name")} /></Field>
      <div className="flex items-end"><Button type="submit" disabled={pending}>{t("doctor.addHoliday")}</Button></div>
    </form>
  );
}
