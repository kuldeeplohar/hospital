"use client";
import { useRef, useState } from "react";
import { PatientPicker } from "@/modules/patients/components/patient-picker";
import { AMBULANCE_KINDS, BLOOD_COMPONENTS, BLOOD_GROUPS, DIET_TYPES } from "@/modules/store/domain/types";
import type { Warning } from "@/shared/errors";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Field, Input, Select } from "@/shared/ui/form-controls";
import { newIdempotencyKey } from "@/shared/ui/use-action-form";
import { useRun, type RunResult } from "@/shared/ui/use-run";
import { searchPatientsAction } from "../patients/actions";
import {
  ambulanceAction, bloodUnitAction, cancelTripAction, completeTripAction, dietAction, discardBloodAction, dispatchAction, equipmentAction, issueBloodAction, outOfOrderAction,
  serviceAction,
} from "./actions";

const asRun = (p: Promise<unknown>) => p as Promise<RunResult>;
type Opt = { id: string; name: string };

function Err({ error }: { error: string | null }) {
  return error ? <p role="alert" className="text-sm text-danger">{error}</p> : null;
}

export function DietForm({ admissionId }: { admissionId: string }) {
  const { run, pending, error, t } = useRun();
  const [v, setV] = useState({ dietType: "NORMAL", notes: "" });
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Field id="dt-type" label={t("store.dietType")}><Select id="dt-type" value={v.dietType} onChange={(e) => setV({ ...v, dietType: e.target.value })}>{DIET_TYPES.map((d) => <option key={d} value={d}>{t(`store.diets.${d}`)}</option>)}</Select></Field>
      <Field id="dt-notes" label={t("common.notes")}><Input id="dt-notes" value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></Field>
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => asRun(dietAction({ admissionId, ...v } as never)), () => setV({ ...v, notes: "" }))}>{t("store.setDiet")}</Button>
      <Err error={error} />
    </div>
  );
}

export function BloodUnitForm() {
  const { run, pending, error, t } = useRun();
  const empty = { unitNumber: "", bloodGroup: "O+", component: "PRBC", volumeMl: "", source: "", collectedOn: "", expiresOn: "" };
  const [v, setV] = useState(empty);
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-4">
        <Field id="bu-no" label={t("store.unitNumber")} required><Input id="bu-no" value={v.unitNumber} onChange={(e) => setV({ ...v, unitNumber: e.target.value })} /></Field>
        <Field id="bu-grp" label={t("patient.bloodGroup")}><Select id="bu-grp" value={v.bloodGroup} onChange={(e) => setV({ ...v, bloodGroup: e.target.value })}>{BLOOD_GROUPS.map((g) => <option key={g}>{g}</option>)}</Select></Field>
        <Field id="bu-comp" label={t("store.component")}><Select id="bu-comp" value={v.component} onChange={(e) => setV({ ...v, component: e.target.value })}>{BLOOD_COMPONENTS.map((c) => <option key={c} value={c}>{t(`store.components.${c}`)}</option>)}</Select></Field>
        <Field id="bu-vol" label={t("store.volume")}><Input id="bu-vol" inputMode="numeric" value={v.volumeMl} onChange={(e) => setV({ ...v, volumeMl: e.target.value })} /></Field>
        <Field id="bu-src" label={t("store.source")}><Input id="bu-src" value={v.source} onChange={(e) => setV({ ...v, source: e.target.value })} /></Field>
        <Field id="bu-col" label={t("store.collectedOn")} required><Input id="bu-col" type="date" value={v.collectedOn} onChange={(e) => setV({ ...v, collectedOn: e.target.value })} /></Field>
        <Field id="bu-exp" label={t("store.expiresOn")} required><Input id="bu-exp" type="date" value={v.expiresOn} onChange={(e) => setV({ ...v, expiresOn: e.target.value })} /></Field>
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button variant="secondary" disabled={pending} onClick={() => run(() => asRun(bloodUnitAction({ ...v, volumeMl: v.volumeMl || undefined } as never)), () => setV(empty))}>{t("store.addUnit")}</Button>
    </div>
  );
}

export function IssueBloodForm({ unitId, version }: { unitId: string; version: number }) {
  const { run, pending, error, t } = useRun();
  const [patient, setPatient] = useState<{ id: string; name: string } | null>(null);
  const [v, setV] = useState({ crossmatch: "COMPATIBLE", charge: "" });
  const [warnings, setWarnings] = useState<Warning[] | null>(null);
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState(false);
  if (!open) return <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>{t("store.issue")}</Button>;
  const go = (acks: { code: string; reason: string }[]) => run(() => asRun(issueBloodAction({ unitId, version, patientId: patient?.id ?? "", crossmatch: v.crossmatch, charge: v.charge || undefined, acknowledgedWarnings: acks } as never)), () => setOpen(false), setWarnings);
  return (
    <div className="mt-2 space-y-2 rounded-md border border-border p-2">
      {patient ? <p><strong>{patient.name}</strong></p> : <PatientPicker search={(i) => searchPatientsAction(i as never)} onPick={(p) => setPatient({ id: p.id, name: p.name })} />}
      <div className="flex flex-wrap items-end gap-2">
        <Field id={`ib-x-${unitId}`} label={t("store.crossmatch")}><Select id={`ib-x-${unitId}`} value={v.crossmatch} onChange={(e) => setV({ ...v, crossmatch: e.target.value })}><option value="COMPATIBLE">{t("store.compatible")}</option><option value="INCOMPATIBLE">{t("store.incompatible")}</option></Select></Field>
        <Field id={`ib-c-${unitId}`} label={t("bill.price")}><Input id={`ib-c-${unitId}`} inputMode="decimal" value={v.charge} onChange={(e) => setV({ ...v, charge: e.target.value })} className="w-28" /></Field>
        <Button size="sm" disabled={!patient || pending} onClick={() => go([])}>{t("store.issue")}</Button>
      </div>
      {warnings ? (
        <div className="space-y-2 rounded-md border-2 border-warning p-2">
          {warnings.map((w) => <Alert key={w.code} tone="warning">{t(w.message, w.params)}</Alert>)}
          <Input aria-label={t("common.reason")} placeholder={t("common.reason")} value={reason} onChange={(e) => setReason(e.target.value)} />
          <Button size="sm" disabled={pending || reason.trim().length < 3} onClick={() => go(warnings.map((w) => ({ code: w.code, reason })))}>{t("common.confirm")}</Button>
        </div>
      ) : null}
      <Err error={error} />
    </div>
  );
}

export function DiscardBlood({ unitId, version }: { unitId: string; version: number }) {
  const { run, pending, error, t } = useRun();
  const [reason, setReason] = useState("");
  return (
    <span className="flex flex-wrap items-center gap-1">
      <Input aria-label={t("common.reason")} placeholder={t("store.discardReason")} value={reason} onChange={(e) => setReason(e.target.value)} className="w-40" />
      <Button size="sm" variant="ghost" disabled={pending || reason.trim().length < 3} onClick={() => run(() => asRun(discardBloodAction({ unitId, version, reason })))}>{t("store.discard")}</Button>
      <Err error={error} />
    </span>
  );
}

export function AmbulanceForm() {
  const { run, pending, error, t } = useRun();
  const [v, setV] = useState({ regNumber: "", kind: "BLS" });
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Field id="am-reg" label={t("store.regNumber")}><Input id="am-reg" value={v.regNumber} onChange={(e) => setV({ ...v, regNumber: e.target.value })} /></Field>
      <Field id="am-kind" label={t("patient.kind")}><Select id="am-kind" value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value })}>{AMBULANCE_KINDS.map((k) => <option key={k} value={k}>{t(`store.ambulanceKinds.${k}`)}</option>)}</Select></Field>
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => asRun(ambulanceAction(v as never)), () => setV({ ...v, regNumber: "" }))}>{t("store.addAmbulance")}</Button>
      <Err error={error} />
    </div>
  );
}

export function DispatchForm({ ambulances }: { ambulances: Opt[] }) {
  const { run, pending, error, t } = useRun();
  const [patient, setPatient] = useState<{ id: string; name: string } | null>(null);
  const empty = { ambulanceId: ambulances[0]?.id ?? "", callerName: "", callerPhone: "", pickup: "", dropAt: "", driverName: "" };
  const [v, setV] = useState(empty);
  const key = useRef(newIdempotencyKey());
  if (!ambulances.length) return <p className="text-sm text-muted-foreground">{t("store.noFreeAmbulance")}</p>;
  return (
    <div className="space-y-2">
      {patient ? <p className="flex items-center gap-2"><strong>{patient.name}</strong> <Button size="sm" variant="ghost" onClick={() => setPatient(null)}>{t("common.change")}</Button></p> : <PatientPicker search={(i) => searchPatientsAction(i as never)} onPick={(p) => setPatient({ id: p.id, name: p.name })} />}
      <div className="grid gap-2 sm:grid-cols-3">
        <Field id="dp-amb" label={t("store.ambulance")}><Select id="dp-amb" value={v.ambulanceId} onChange={(e) => setV({ ...v, ambulanceId: e.target.value })}>{ambulances.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
        <Field id="dp-caller" label={t("store.caller")}><Input id="dp-caller" value={v.callerName} onChange={(e) => setV({ ...v, callerName: e.target.value })} /></Field>
        <Field id="dp-phone" label={t("patient.phone")}><Input id="dp-phone" inputMode="tel" value={v.callerPhone} onChange={(e) => setV({ ...v, callerPhone: e.target.value })} /></Field>
        <Field id="dp-pick" label={t("store.pickup")} required><Input id="dp-pick" value={v.pickup} onChange={(e) => setV({ ...v, pickup: e.target.value })} /></Field>
        <Field id="dp-drop" label={t("store.drop")} required><Input id="dp-drop" value={v.dropAt} onChange={(e) => setV({ ...v, dropAt: e.target.value })} /></Field>
        <Field id="dp-drv" label={t("store.driver")}><Input id="dp-drv" value={v.driverName} onChange={(e) => setV({ ...v, driverName: e.target.value })} /></Field>
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button variant="danger" disabled={pending} onClick={() => run(() => asRun(dispatchAction({ ...v, patientId: patient?.id, callerName: v.callerName || undefined, callerPhone: v.callerPhone || undefined, driverName: v.driverName || undefined, idempotencyKey: key.current } as never)), () => { key.current = newIdempotencyKey(); setV(empty); setPatient(null); })}>{t("store.dispatch")}</Button>
    </div>
  );
}

export function TripActions({ tripId, version, hasPatient }: { tripId: string; version: number; hasPatient: boolean }) {
  const { run, pending, error, t } = useRun();
  const [v, setV] = useState({ distanceKm: "", charge: "", reason: "" });
  return (
    <div className="mt-1 flex flex-wrap items-end gap-2">
      <Input aria-label={t("store.distance")} placeholder={t("store.distance")} inputMode="decimal" value={v.distanceKm} onChange={(e) => setV({ ...v, distanceKm: e.target.value })} className="w-24" />
      {hasPatient ? <Input aria-label={t("bill.price")} placeholder={t("bill.price")} inputMode="decimal" value={v.charge} onChange={(e) => setV({ ...v, charge: e.target.value })} className="w-24" /> : null}
      <Button size="sm" disabled={pending} onClick={() => run(() => asRun(completeTripAction({ tripId, version, distanceKm: v.distanceKm || undefined, charge: v.charge || undefined } as never)))}>{t("store.complete")}</Button>
      <Input aria-label={t("common.reason")} placeholder={t("common.reason")} value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} className="w-32" />
      <Button size="sm" variant="ghost" disabled={pending || v.reason.trim().length < 3} onClick={() => run(() => asRun(cancelTripAction({ tripId, version, reason: v.reason })))}>{t("common.cancel")}</Button>
      <Err error={error} />
    </div>
  );
}

export function EquipmentForm() {
  const { run, pending, error, t } = useRun();
  const empty = { assetTag: "", name: "", location: "", serviceIntervalDays: "180", lastServiceOn: "" };
  const [v, setV] = useState(empty);
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-5">
        <Field id="eq-tag" label={t("store.assetTag")} required><Input id="eq-tag" value={v.assetTag} onChange={(e) => setV({ ...v, assetTag: e.target.value })} /></Field>
        <Field id="eq-name" label={t("store.equipmentName")} required><Input id="eq-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
        <Field id="eq-loc" label={t("store.location")}><Input id="eq-loc" value={v.location} onChange={(e) => setV({ ...v, location: e.target.value })} /></Field>
        <Field id="eq-int" label={t("store.interval")}><Input id="eq-int" inputMode="numeric" value={v.serviceIntervalDays} onChange={(e) => setV({ ...v, serviceIntervalDays: e.target.value })} /></Field>
        <Field id="eq-last" label={t("store.lastService")}><Input id="eq-last" type="date" value={v.lastServiceOn} onChange={(e) => setV({ ...v, lastServiceOn: e.target.value })} /></Field>
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button variant="secondary" disabled={pending} onClick={() => run(() => asRun(equipmentAction({ ...v, location: v.location || undefined, serviceIntervalDays: Number(v.serviceIntervalDays), lastServiceOn: v.lastServiceOn || undefined } as never)), () => setV(empty))}>{t("store.addEquipment")}</Button>
    </div>
  );
}

export function ServiceForm({ equipmentId, version, outOfOrder }: { equipmentId: string; version: number; outOfOrder: boolean }) {
  const { run, pending, error, t } = useRun();
  const [v, setV] = useState({ servicedOn: "", vendor: "", cost: "", reason: "" });
  return (
    <div className="mt-1 flex flex-wrap items-end gap-2">
      <Input aria-label={t("store.servicedOn")} type="date" value={v.servicedOn} onChange={(e) => setV({ ...v, servicedOn: e.target.value })} className="w-40" />
      <Input aria-label={t("store.vendor")} placeholder={t("store.vendor")} value={v.vendor} onChange={(e) => setV({ ...v, vendor: e.target.value })} className="w-32" />
      <Input aria-label={t("store.cost")} placeholder={t("store.cost")} inputMode="decimal" value={v.cost} onChange={(e) => setV({ ...v, cost: e.target.value })} className="w-24" />
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => asRun(serviceAction({ equipmentId, servicedOn: v.servicedOn, vendor: v.vendor || undefined, cost: v.cost || "0" } as never)))}>{t("store.recordService")}</Button>
      <Input aria-label={t("common.reason")} placeholder={t("common.reason")} value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} className="w-32" />
      <Button size="sm" variant="ghost" disabled={pending || v.reason.trim().length < 3} onClick={() => run(() => asRun(outOfOrderAction({ equipmentId, version, outOfOrder: !outOfOrder, reason: v.reason })))}>{outOfOrder ? t("store.backInService") : t("store.outOfOrder")}</Button>
      <Err error={error} />
    </div>
  );
}
