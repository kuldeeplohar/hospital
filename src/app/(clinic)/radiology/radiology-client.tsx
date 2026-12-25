"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { PatientPicker } from "@/modules/patients/components/patient-picker";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Field, Input, Select, Textarea } from "@/shared/ui/form-controls";
import { searchPatientsAction } from "../patients/actions";
import { radiologyApproveAction, radiologyDeliverAction, radiologyOrderAction, radiologyReportAction, radiologyUploadAction } from "../lab/actions";

export function RadiologyOrderForm() {
  const { t } = useI18n();
  const router = useRouter();
  const [patient, setPatient] = useState<{ id: string; name: string } | null>(null);
  const [v, setV] = useState({ modality: "XRAY", studyName: "", price: "" });
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2">
      {patient ? <p><strong>{patient.name}</strong></p> : <PatientPicker search={(i) => searchPatientsAction(i as never)} onPick={(p) => setPatient({ id: p.id, name: p.name })} />}
      <div className="grid gap-2 sm:grid-cols-4">
        <Field id="ro-mod" label={t("lab.modality")}><Select id="ro-mod" value={v.modality} onChange={(e) => setV({ ...v, modality: e.target.value })}>{["XRAY", "USG", "CT", "MRI", "ECG", "ECHO", "OTHER"].map((m) => <option key={m}>{m}</option>)}</Select></Field>
        <Field id="ro-study" label={t("lab.study")} required className="sm:col-span-2"><Input id="ro-study" value={v.studyName} onChange={(e) => setV({ ...v, studyName: e.target.value })} /></Field>
        <Field id="ro-price" label={t("bill.price")}><Input id="ro-price" inputMode="decimal" value={v.price} onChange={(e) => setV({ ...v, price: e.target.value })} /></Field>
      </div>
      {msg ? <Alert tone="info">{msg}</Alert> : null}
      <Button disabled={!patient || pending} onClick={() => start(async () => { const r = await radiologyOrderAction({ patientId: patient!.id, ...v, price: v.price || "0" } as never); setMsg(r.ok ? r.data.number : t(r.error.message)); if (r.ok) router.refresh(); })}>{t("lab.order")}</Button>
    </div>
  );
}

export function RadiologyRow({ order, canUpload, canReport }: { order: { id: string; version: number; status: string; reportText: string | null; files: { id: string; fileName: string }[] }; canUpload: boolean; canReport: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(order.reportText ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const approved = order.status === "APPROVED";
  return (
    <div className="space-y-2 text-sm">
      {order.files.length ? <p>{t("lab.files")}: {order.files.map((f) => f.fileName).join(", ")}</p> : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!approved && canUpload ? (
        <>
          <input ref={ref} type="file" className="hidden" accept="image/jpeg,image/png,image/webp,application/pdf,.dcm,application/dicom" onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const fd = new FormData(); fd.set("file", file); fd.set("orderId", order.id);
            start(async () => { const r = await radiologyUploadAction(fd); if (!r.ok) setError(t(r.error.fieldErrors?.file?.[0] ?? r.error.message, r.error.params)); router.refresh(); });
          }} />
          <Button size="sm" variant="secondary" disabled={pending} onClick={() => ref.current?.click()}>{t("patient.upload")}</Button>
        </>
      ) : null}
      {!approved && canReport ? (
        <div className="space-y-1">
          <Textarea aria-label={t("lab.report")} value={text} maxLength={8000} onChange={(e) => setText(e.target.value)} />
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" disabled={pending} onClick={() => start(async () => { const r = await radiologyReportAction({ orderId: order.id, version: order.version, reportText: text }); if (!r.ok) setError(t(r.error.message)); router.refresh(); })}>{t("common.save")}</Button>
            {order.status === "REPORTED" ? <Button size="sm" disabled={pending} onClick={() => start(async () => { const r = await radiologyApproveAction({ orderId: order.id, version: order.version }); if (!r.ok) setError(t(r.error.message)); router.refresh(); })}>{t("lab.approve")}</Button> : null}
          </div>
        </div>
      ) : null}
      {approved ? (
        <div className="flex gap-2">
          <Button size="sm" asChild variant="secondary"><a href={`/api/pdf/radiology/${order.id}`} target="_blank" rel="noreferrer">{t("rx.pdf")}</a></Button>
          <Button size="sm" disabled={pending} onClick={() => start(async () => { await radiologyDeliverAction({ orderId: order.id, channel: "WHATSAPP" }); router.refresh(); })}>{t("lab.sendWhatsApp")}</Button>
        </div>
      ) : null}
    </div>
  );
}
