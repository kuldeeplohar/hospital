"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Field, Input, Select } from "@/shared/ui/form-controls";
import { createLeadAction, createPackageAction, updateLeadAction } from "./actions";

export function LeadForm() {
  const { t } = useI18n();
  const router = useRouter();
  const [v, setV] = useState({ name: "", phone: "", source: "WALK_IN", interest: "", notes: "", followUpDate: "" });
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [pending, start] = useTransition();
  const err = (k: string) => (errors[k]?.[0] ? t(errors[k]![0]!) : undefined);
  return (
    <form className="grid gap-2 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await createLeadAction(v as never); if (r.ok) { setV({ ...v, name: "", phone: "", interest: "", notes: "" }); setErrors({}); router.refresh(); } else setErrors(r.error.fieldErrors ?? {}); }); }}>
      <Field id="ld-name" label={t("common.name")} error={err("name")} required><Input id="ld-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
      <Field id="ld-phone" label={t("common.phone")} error={err("phone")}><Input id="ld-phone" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} /></Field>
      <Field id="ld-src" label={t("leads.source")}><Select id="ld-src" value={v.source} onChange={(e) => setV({ ...v, source: e.target.value })}>{["WALK_IN", "PHONE", "WHATSAPP", "WEBSITE", "CAMP", "REFERRAL", "OTHER"].map((s) => <option key={s}>{s}</option>)}</Select></Field>
      <Field id="ld-int" label={t("leads.interest")}><Input id="ld-int" value={v.interest} onChange={(e) => setV({ ...v, interest: e.target.value })} /></Field>
      <Field id="ld-fu" label={t("leads.followUp")} error={err("followUpDate")}><Input id="ld-fu" type="date" value={v.followUpDate} onChange={(e) => setV({ ...v, followUpDate: e.target.value })} /></Field>
      <div className="flex items-end"><Button type="submit" disabled={pending}>{t("common.add")}</Button></div>
    </form>
  );
}

export function LeadStatus({ leadId, version, status }: { leadId: string; version: number; status: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Select aria-label={t("common.status")} className="w-36" value={status} disabled={pending} onChange={(e) => start(async () => { await updateLeadAction({ leadId, version, status: e.target.value as never }); router.refresh(); })}>
      {["NEW", "CONTACTED", "CONVERTED", "LOST"].map((s) => <option key={s} value={s}>{t(`leads.status.${s}`)}</option>)}
    </Select>
  );
}

export function PackageForm() {
  const { t } = useI18n();
  const router = useRouter();
  const [v, setV] = useState({ name: "", price: "", services: "" });
  const [pending, start] = useTransition();
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await createPackageAction({ name: v.name, price: v.price, services: v.services.split(",").map((s) => s.trim()).filter(Boolean) } as never); if (r.ok) { setV({ name: "", price: "", services: "" }); router.refresh(); } }); }}>
      <Field id="pk-name" label={t("common.name")} required><Input id="pk-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
      <Field id="pk-price" label={t("bill.price")} required><Input id="pk-price" inputMode="decimal" value={v.price} onChange={(e) => setV({ ...v, price: e.target.value })} className="w-28" /></Field>
      <Field id="pk-svc" label={t("leads.services")}><Input id="pk-svc" value={v.services} onChange={(e) => setV({ ...v, services: e.target.value })} /></Field>
      <Button type="submit" disabled={pending}>{t("common.add")}</Button>
    </form>
  );
}
