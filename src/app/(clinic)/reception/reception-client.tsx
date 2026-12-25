"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { emptyPatient, PatientForm } from "@/modules/patients/components/patient-form";
import { PatientPicker } from "@/modules/patients/components/patient-picker";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert, Section } from "@/shared/ui/display";
import { Field, Select } from "@/shared/ui/form-controls";
import { newIdempotencyKey } from "@/shared/ui/use-action-form";
import { registerPatientAction, searchPatientsAction } from "../patients/actions";
import { walkInTokenAction } from "../appointments/actions";

type Picked = { id: string; name: string; uhid: string; phone: string | null };

/**
 * Reception works mostly by keyboard: search or register a patient, create a
 * token (and, with billing on, take payment) from one screen.
 */
export function ReceptionClient({ doctors, preset, canRegister, canBill, writable }: { doctors: { id: string; name: string; room: string | null }[]; preset: Picked | null; canRegister: boolean; canBill: boolean; writable: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const searchRef = useRef<HTMLInputElement>(null);
  const doctorRef = useRef<HTMLSelectElement>(null);
  const [patient, setPatient] = useState<Picked | null>(preset);
  const [registering, setRegistering] = useState(false);
  const [doctorId, setDoctorId] = useState(doctors[0]?.id ?? "");
  const [priority, setPriority] = useState<"NORMAL" | "EMERGENCY">("NORMAL");
  const [result, setResult] = useState<{ label: string; encounterId: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const key = useRef(newIdempotencyKey());

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
      if (e.key === "/" && !typing) { e.preventDefault(); setRegistering(false); searchRef.current?.focus(); }
      if (e.altKey && (e.key === "n" || e.key === "N") && canRegister) { e.preventDefault(); setRegistering(true); setPatient(null); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canRegister]);

  useEffect(() => {
    if (patient) doctorRef.current?.focus();
  }, [patient]);

  const createToken = () =>
    start(async () => {
      if (!patient) return;
      setError(null);
      const r = await walkInTokenAction({ patientId: patient.id, doctorId, priority, idempotencyKey: key.current });
      if (!r.ok) { setError(t(r.error.message, r.error.params)); return; }
      key.current = newIdempotencyKey();
      setResult({ label: r.data.label, encounterId: r.data.encounterId });
      router.refresh();
    });

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
      <Section title={t("patient.search")} actions={canRegister && writable ? <Button size="sm" variant="secondary" onClick={() => { setRegistering(true); setPatient(null); }}>{t("reception.registerNew")}</Button> : null}>
        {registering ? (
          <PatientForm
            compact
            mode="create"
            initial={emptyPatient}
            action={(v) => registerPatientAction(v as never)}
            onSaved={(d) => { setRegistering(false); setPatient({ id: d.id!, name: "", uhid: d.uhid ?? "", phone: null }); router.refresh(); }}
          />
        ) : (
          <PatientPicker inputRef={searchRef} autoFocus={!preset} search={(i) => searchPatientsAction(i as never)} onPick={(p) => { setPatient({ id: p.id, name: p.name, uhid: p.uhid, phone: p.phone }); setResult(null); }} />
        )}
      </Section>
      <Section title={t("reception.selected")}>
        {!patient ? <p className="text-muted-foreground">{t("appt.choosePatient")}</p> : (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); createToken(); }}>
            <p className="text-lg"><Link href={`/patients/${patient.id}`} className="font-semibold text-accent underline-offset-4 hover:underline">{patient.name || patient.uhid}</Link> <span className="font-mono text-sm">{patient.uhid}</span></p>
            <Field id="rc-doctor" label={t("appt.doctor")} required>
              <Select id="rc-doctor" ref={doctorRef} value={doctorId} onChange={(e) => setDoctorId(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); createToken(); } }}>
                {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}{d.room ? ` (${t("doctor.room")} ${d.room})` : ""}</option>)}
              </Select>
            </Field>
            <fieldset className="flex gap-4">
              <legend className="sr-only">{t("opd.token")}</legend>
              <label className="inline-flex min-h-11 items-center gap-2"><input type="radio" name="prio" checked={priority === "NORMAL"} onChange={() => setPriority("NORMAL")} className="size-5 accent-accent" />{t("opd.normal")}</label>
              <label className="inline-flex min-h-11 items-center gap-2"><input type="radio" name="prio" checked={priority === "EMERGENCY"} onChange={() => setPriority("EMERGENCY")} className="size-5 accent-accent" />{t("opd.emergency")}</label>
            </fieldset>
            {error ? <Alert tone="danger">{error}</Alert> : null}
            {result ? (
              <Alert tone="success" title={t("opd.tokenCreated", { label: result.label })}>
                {canBill ? <Link className="font-medium underline" href={`/billing/new?encounterId=${result.encounterId}`}>{t("menu.billing")} →</Link> : null}
              </Alert>
            ) : null}
            <Button type="submit" size="lg" disabled={pending || !writable || !doctorId}>{pending ? t("common.saving") : t("reception.createToken")} (Enter)</Button>
          </form>
        )}
      </Section>
    </div>
  );
}
