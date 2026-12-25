"use client";
import { useState } from "react";
import { useFieldArray } from "react-hook-form";
import { patientCreateFormSchema, patientEditFormSchema } from "../schemas/patient.schemas";
import { BLOOD_GROUPS } from "../domain/types";
import type { ActionResult } from "@/shared/action-result";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Field, Input, Select, Textarea } from "@/shared/ui/form-controls";
import { useActionForm } from "@/shared/ui/use-action-form";

export type PatientFormValues = {
  name: string; gender: "MALE" | "FEMALE" | "OTHER" | "NOT_STATED"; dob: string; ageYears: string; phone: string; phoneMissingReason: string;
  email: string; address: string; city: string; pincode: string; bloodGroup: string; abhaNumber: string; guardianName: string;
  guardianRelation: string; notes: string; familyOfPatientId?: string; familyRelation?: string;
  allergies?: { allergen: string; reaction: string; severity: "MILD" | "MODERATE" | "SEVERE" | "UNKNOWN" }[];
};

export const emptyPatient: PatientFormValues = {
  name: "", gender: "NOT_STATED", dob: "", ageYears: "", phone: "", phoneMissingReason: "", email: "", address: "", city: "", pincode: "",
  bloodGroup: "", abhaNumber: "", guardianName: "", guardianRelation: "", notes: "", familyRelation: "", allergies: [],
};

export function PatientForm({
  mode, initial, action, onSaved, compact,
}: {
  mode: "create" | "edit";
  initial: PatientFormValues;
  action: (values: Record<string, unknown>) => Promise<ActionResult<{ id?: string; uhid?: string; version?: number }>>;
  onSaved: (data: { id?: string; uhid?: string }) => void;
  compact?: boolean;
}) {
  const { t } = useI18n();
  const [more, setMore] = useState(!compact);
  const { form, onSubmit, pending, formError, fieldError, warningDialog } = useActionForm<PatientFormValues, { id?: string; uhid?: string }>({
    schema: mode === "create" ? patientCreateFormSchema : patientEditFormSchema,
    defaultValues: initial,
    idempotent: mode === "create",
    action: (v) => action(v as never),
    onSuccess: (d) => onSaved(d),
  });
  const allergies = useFieldArray({ control: form.control, name: "allergies" as never });
  const inv = (name: keyof PatientFormValues) => ({ id: `pf-${name}`, "aria-invalid": !!fieldError(name), "aria-describedby": fieldError(name) ? `pf-${name}-error` : undefined, ...form.register(name) });
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {formError ? <Alert tone="danger" className="sm:col-span-2 lg:col-span-3">{formError}</Alert> : null}
      <Field id="pf-name" error={fieldError("name")} label={t("common.name")} required><Input autoFocus autoComplete="off" {...inv("name")} /></Field>
      <Field id="pf-phone" error={fieldError("phone")} label={t("common.phone")}><Input inputMode="tel" autoComplete="off" {...inv("phone")} /></Field>
      <Field id="pf-gender" error={fieldError("gender")} label={t("patient.gender")}>
        <Select {...inv("gender")}>
          {(["MALE", "FEMALE", "OTHER", "NOT_STATED"] as const).map((g) => <option key={g} value={g}>{t(`patient.genders.${g}`)}</option>)}
        </Select>
      </Field>
      <Field id="pf-dob" error={fieldError("dob")} label={t("patient.dob")}><Input type="date" {...inv("dob")} /></Field>
      <Field id="pf-ageYears" error={fieldError("ageYears")} label={t("patient.age")} hint={t("patient.ageHint")}><Input inputMode="numeric" {...inv("ageYears")} /></Field>
      <Field id="pf-phoneMissingReason" error={fieldError("phoneMissingReason")} label={t("patient.phoneMissingReason")}><Input {...inv("phoneMissingReason")} /></Field>
      {!more ? (
        <div className="sm:col-span-2 lg:col-span-3"><Button type="button" variant="link" onClick={() => setMore(true)}>+ {t("patient.details")}</Button></div>
      ) : (
        <>
          <Field id="pf-guardianName" error={fieldError("guardianName")} label={t("patient.guardianName")}><Input {...inv("guardianName")} /></Field>
          <Field id="pf-guardianRelation" error={fieldError("guardianRelation")} label={t("patient.guardianRelation")}><Input {...inv("guardianRelation")} /></Field>
          <Field id="pf-email" error={fieldError("email")} label={t("common.email")}><Input type="email" {...inv("email")} /></Field>
          <Field id="pf-address" error={fieldError("address")} label={t("patient.address")} className="sm:col-span-2"><Input {...inv("address")} /></Field>
          <Field id="pf-city" error={fieldError("city")} label={t("patient.city")}><Input {...inv("city")} /></Field>
          <Field id="pf-pincode" error={fieldError("pincode")} label={t("patient.pincode")}><Input inputMode="numeric" maxLength={6} {...inv("pincode")} /></Field>
          <Field id="pf-bloodGroup" error={fieldError("bloodGroup")} label={t("patient.bloodGroup")}>
            <Select {...inv("bloodGroup")}><option value="">—</option>{BLOOD_GROUPS.map((b) => <option key={b}>{b}</option>)}</Select>
          </Field>
          <Field id="pf-abhaNumber" error={fieldError("abhaNumber")} label={t("patient.abha")} hint={t("patient.abhaNote")}><Input inputMode="numeric" {...inv("abhaNumber")} /></Field>
          <Field id="pf-notes" error={fieldError("notes")} label={t("patient.notes")} className="sm:col-span-2 lg:col-span-3"><Textarea maxLength={1000} {...inv("notes")} /></Field>
        </>
      )}
      {mode === "create" ? (
        <fieldset className="sm:col-span-2 lg:col-span-3">
          <legend className="text-sm font-semibold">{t("patient.allergies")}</legend>
          {allergies.fields.map((fld, i) => (
            <div key={fld.id} className="mt-2 grid gap-2 sm:grid-cols-[2fr_2fr_1fr_auto]">
              <Input aria-label={t("patient.allergen")} placeholder={t("patient.allergen")} {...form.register(`allergies.${i}.allergen` as never)} />
              <Input aria-label={t("patient.reaction")} placeholder={t("patient.reaction")} {...form.register(`allergies.${i}.reaction` as never)} />
              <Select aria-label={t("patient.severity")} {...form.register(`allergies.${i}.severity` as never)}>
                {(["UNKNOWN", "MILD", "MODERATE", "SEVERE"] as const).map((s) => <option key={s} value={s}>{t(`patient.severities.${s}`)}</option>)}
              </Select>
              <Button type="button" variant="ghost" onClick={() => allergies.remove(i)}>{t("common.delete")}</Button>
            </div>
          ))}
          <Button type="button" variant="secondary" size="sm" className="mt-2" onClick={() => allergies.append({ allergen: "", reaction: "", severity: "UNKNOWN" } as never)}>+ {t("patient.addAllergy")}</Button>
        </fieldset>
      ) : null}
      <div className="sm:col-span-2 lg:col-span-3">
        <Button type="submit" disabled={pending}>{pending ? t("common.saving") : mode === "create" ? t("patient.new") : t("common.save")}</Button>
      </div>
      {warningDialog}
    </form>
  );
}
