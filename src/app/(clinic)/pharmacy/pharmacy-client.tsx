"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { PatientPicker } from "@/modules/patients/components/patient-picker";
import type { Warning } from "@/shared/errors";
import { useI18n } from "@/shared/i18n/client";
import { formatPaise } from "@/shared/money";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Checkbox, Field, Input, Select, Textarea } from "@/shared/ui/form-controls";
import { newIdempotencyKey } from "@/shared/ui/use-action-form";
import { searchPatientsAction } from "../patients/actions";
import { adjustAction, batchesAction, createSupplierAction, patientRxAction, purchaseAction, saveItemAction, searchItemsAction, sellAction } from "./actions";

type ItemHit = { id: string; name: string; strength: string | null; rxOnly: boolean; stock: number };

function ItemSearch({ onPick }: { onPick: (i: ItemHit) => void }) {
  const { t } = useI18n();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<ItemHit[]>([]);
  useEffect(() => {
    if (q.trim().length < 2) return;
    const id = setTimeout(async () => { const r = await searchItemsAction({ q }); setHits(r.ok ? r.data : []); }, 200);
    return () => clearTimeout(id);
  }, [q]);
  return (
    <div className="relative">
      <Input aria-label={t("ph.searchMedicine")} placeholder={t("ph.searchMedicine")} value={q} onChange={(e) => setQ(e.target.value)} />
      {q.trim().length >= 2 && hits.length ? (
        <ul className="absolute z-20 mt-1 w-full rounded-md border border-border bg-surface shadow-lg">
          {hits.map((h) => (
            <li key={h.id}><button type="button" className="flex min-h-11 w-full justify-between px-3 text-left hover:bg-muted" onClick={() => { onPick(h); setQ(""); setHits([]); }}>
              <span>{h.name} {h.strength ?? ""} {h.rxOnly ? "(Rx)" : ""}</span><span className="text-sm text-muted-foreground">{t("ph.qty")}: {h.stock}</span>
            </button></li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function SaleForm() {
  const { t } = useI18n();
  const router = useRouter();
  const [patient, setPatient] = useState<{ id: string; name: string } | null>(null);
  const [rx, setRx] = useState<{ id: string; items: { medicineName: string; dose: string; frequency: string; durationDays: number }[] } | null>(null);
  const [allergies, setAllergies] = useState<string[]>([]);
  const [useRx, setUseRx] = useState(false);
  const [lines, setLines] = useState<{ item: ItemHit; quantity: string }[]>([]);
  const [warnings, setWarnings] = useState<Warning[] | null>(null);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string; invoiceId?: string | null } | null>(null);
  const [pending, start] = useTransition();
  const key = useRef(newIdempotencyKey());

  const submit = (acks: { code: string; reason: string }[] = []) =>
    start(async () => {
      setMsg(null);
      const r = await sellAction({ patientId: patient?.id, prescriptionId: useRx ? rx?.id : undefined, lines: lines.map((l) => ({ itemId: l.item.id, quantity: l.quantity })), acknowledgedWarnings: acks, idempotencyKey: key.current } as never);
      if (r.ok) {
        key.current = newIdempotencyKey();
        setMsg({ tone: "success", text: `${t("ph.sold")} ${(r.data as { number?: string }).number ?? ""}`, invoiceId: (r.data as { invoiceId?: string | null }).invoiceId });
        setLines([]); setWarnings(null); setReason("");
        router.refresh();
        return;
      }
      if (r.error.code === "WARNINGS_REQUIRE_REASON" && r.error.warnings) { setWarnings(r.error.warnings); return; }
      setMsg({ tone: "danger", text: t(r.error.message, r.error.params) });
    });

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-3">
        {patient ? (
          <div className="flex items-center justify-between rounded-md border border-border px-3 py-2"><strong>{patient.name}</strong><Button size="sm" variant="ghost" onClick={() => { setPatient(null); setRx(null); setAllergies([]); }}>{t("common.edit")}</Button></div>
        ) : (
          <PatientPicker search={(i) => searchPatientsAction(i as never)} onPick={async (p) => {
            setPatient({ id: p.id, name: p.name });
            const r = await patientRxAction({ patientId: p.id });
            if (r.ok) { setRx(r.data.prescription); setAllergies(r.data.allergies); setUseRx(!!r.data.prescription); }
          }} />
        )}
        {allergies.length ? <Alert tone="danger" title={t("patient.allergyBanner")}>{allergies.join(", ")}</Alert> : null}
        {rx ? (
          <div className="rounded-md border border-border p-3 text-sm">
            <label className="mb-2 inline-flex items-center gap-2 font-semibold"><Checkbox checked={useRx} onChange={(e) => setUseRx(e.target.checked)} />{t("ph.againstRx")}</label>
            <ul className="list-disc pl-5">{rx.items.map((i, n) => <li key={n}>{i.medicineName} — {i.dose}, {i.frequency}, {i.durationDays}d</li>)}</ul>
          </div>
        ) : null}
        <ItemSearch onPick={(item) => setLines((ls) => [...ls, { item, quantity: "1" }])} />
      </div>
      <div className="space-y-2">
        {lines.length === 0 ? <p className="text-sm text-muted-foreground">{t("bill.noLines")}</p> : lines.map((l, i) => (
          <div key={`${l.item.id}-${i}`} className="flex items-center gap-2">
            <span className="flex-1">{l.item.name} {l.item.rxOnly ? "(Rx)" : ""}</span>
            <Input aria-label={t("ph.qty")} inputMode="numeric" className="w-20" value={l.quantity} onChange={(e) => setLines((ls) => ls.map((x, n) => (n === i ? { ...x, quantity: e.target.value } : x)))} />
            <Button size="sm" variant="ghost" onClick={() => setLines((ls) => ls.filter((_, n) => n !== i))}>{t("common.delete")}</Button>
          </div>
        ))}
        {msg ? <Alert tone={msg.tone}>{msg.text} {msg.invoiceId ? <Link className="underline" href={`/billing/${msg.invoiceId}`}>{t("bill.collect")} →</Link> : null}</Alert> : null}
        {warnings ? (
          <div className="space-y-2 rounded-md border-2 border-warning p-2">
            {warnings.map((w) => <Alert key={w.code} tone="warning">{t(w.message, w.params)}</Alert>)}
            <Field id="ph-reason" label={t("common.reason")} required><Input id="ph-reason" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
            <Button disabled={pending || reason.trim().length < 3} onClick={() => submit(warnings.map((w) => ({ code: w.code, reason })))}>{t("common.confirm")}</Button>
          </div>
        ) : null}
        <Button size="lg" disabled={pending || lines.length === 0} onClick={() => submit()}>{t("ph.sell")}</Button>
      </div>
    </div>
  );
}

export function StockRowActions({ itemId, canAdjust }: { itemId: string; canAdjust: boolean }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [batches, setBatches] = useState<{ id: string; batchNo: string; expiryDate: string | null; quantity: number; mrpPaise: number; salePricePaise: number }[]>([]);
  const [pending, start] = useTransition();
  return (
    <div>
      <Button size="sm" variant="secondary" onClick={async () => { if (!open) { const r = await batchesAction({ itemId }); if (r.ok) setBatches(r.data); } setOpen(!open); }}>{t("ph.batches")}</Button>
      {open ? (
        <ul className="mt-2 space-y-1 text-sm">
          {batches.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-2">
              <span className="font-mono">{b.batchNo}</span><span>{b.expiryDate ? new Intl.DateTimeFormat(locale === "hi" ? "hi-IN" : "en-IN", { timeZone: "UTC", month: "short", year: "numeric" }).format(new Date(`${b.expiryDate}T00:00:00Z`)) : "—"}</span>
              <span>{t("ph.qty")} {b.quantity}</span><span>MRP {formatPaise(b.mrpPaise)}</span>
              {canAdjust ? <Button size="sm" variant="ghost" disabled={pending} onClick={() => {
                const counted = window.prompt(t("ph.counted"), String(b.quantity));
                if (counted === null) return;
                const reason = window.prompt(t("common.reason"));
                if (!reason) return;
                start(async () => { await adjustAction({ batchId: b.id, countedQuantity: Number(counted), reason }); setOpen(false); router.refresh(); });
              }}>{t("ph.adjust")}</Button> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function PurchaseForm({ suppliers, items }: { suppliers: { id: string; name: string }[]; items: { id: string; name: string }[] }) {
  const { t } = useI18n();
  const router = useRouter();
  const empty = { itemId: items[0]?.id ?? "", batchNo: "", expiryDate: "", mfgDate: "", quantity: "", cost: "", mrp: "", salePrice: "" };
  const [head, setHead] = useState(() => ({ supplierId: suppliers[0]?.id ?? "", invoiceNo: "", invoiceDate: new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10) }));
  const [lines, setLines] = useState([empty]);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [pending, start] = useTransition();
  const key = useRef(newIdempotencyKey());
  const err = (k: string) => (errors[k]?.[0] ? t(errors[k]![0]!) : undefined);
  if (!suppliers.length || !items.length) return <p className="text-sm text-muted-foreground">{t("ph.needSupplierItem")}</p>;
  return (
    <form className="space-y-3" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        setErrors({}); setMsg(null);
        const r = await purchaseAction({ ...head, lines, idempotencyKey: key.current } as never);
        if (r.ok) { key.current = newIdempotencyKey(); setLines([empty]); setMsg({ tone: "success", text: `${t("ph.purchased")} ${(r.data as { number: string }).number}` }); router.refresh(); }
        else { setErrors(r.error.fieldErrors ?? {}); setMsg({ tone: "danger", text: t(r.error.message, r.error.params) }); }
      });
    }}>
      <div className="grid gap-2 sm:grid-cols-3">
        <Field id="pu-sup" label={t("ph.supplier")}><Select id="pu-sup" value={head.supplierId} onChange={(e) => setHead({ ...head, supplierId: e.target.value })}>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
        <Field id="pu-inv" label={t("ph.supplierInvoice")} error={err("invoiceNo")} required><Input id="pu-inv" value={head.invoiceNo} onChange={(e) => setHead({ ...head, invoiceNo: e.target.value })} /></Field>
        <Field id="pu-date" label={t("common.date")} error={err("invoiceDate")}><Input id="pu-date" type="date" value={head.invoiceDate} onChange={(e) => setHead({ ...head, invoiceDate: e.target.value })} /></Field>
      </div>
      {lines.map((l, i) => {
        const set = (k: keyof typeof l, v: string) => setLines((ls) => ls.map((x, n) => (n === i ? { ...x, [k]: v } : x)));
        return (
          <div key={i} className="grid gap-2 rounded-md border border-border p-2 sm:grid-cols-4">
            <Field id={`pl-item-${i}`} label={t("ph.item")} className="sm:col-span-2"><Select id={`pl-item-${i}`} value={l.itemId} onChange={(e) => set("itemId", e.target.value)}>{items.map((it) => <option key={it.id} value={it.id}>{it.name}</option>)}</Select></Field>
            <Field id={`pl-batch-${i}`} label={t("ph.batch")} error={err(`lines.${i}.batchNo`)} required><Input id={`pl-batch-${i}`} value={l.batchNo} onChange={(e) => set("batchNo", e.target.value)} /></Field>
            <Field id={`pl-qty-${i}`} label={t("ph.qty")} error={err(`lines.${i}.quantity`)} required><Input id={`pl-qty-${i}`} inputMode="numeric" value={l.quantity} onChange={(e) => set("quantity", e.target.value)} /></Field>
            <Field id={`pl-mfg-${i}`} label={t("ph.mfg")} error={err(`lines.${i}.mfgDate`)}><Input id={`pl-mfg-${i}`} type="date" value={l.mfgDate} onChange={(e) => set("mfgDate", e.target.value)} /></Field>
            <Field id={`pl-exp-${i}`} label={t("ph.expiry")} error={err(`lines.${i}.expiryDate`)}><Input id={`pl-exp-${i}`} type="date" value={l.expiryDate} onChange={(e) => set("expiryDate", e.target.value)} /></Field>
            <Field id={`pl-cost-${i}`} label={t("ph.cost")} error={err(`lines.${i}.cost`)} required><Input id={`pl-cost-${i}`} inputMode="decimal" value={l.cost} onChange={(e) => set("cost", e.target.value)} /></Field>
            <Field id={`pl-mrp-${i}`} label="MRP (₹)" error={err(`lines.${i}.mrp`)} required><Input id={`pl-mrp-${i}`} inputMode="decimal" value={l.mrp} onChange={(e) => set("mrp", e.target.value)} /></Field>
            <Field id={`pl-sp-${i}`} label={t("ph.salePrice")} error={err(`lines.${i}.salePrice`)} required><Input id={`pl-sp-${i}`} inputMode="decimal" value={l.salePrice} onChange={(e) => set("salePrice", e.target.value)} /></Field>
          </div>
        );
      })}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={() => setLines((ls) => [...ls, empty])}>+ {t("ph.addLine")}</Button>
        <Button type="submit" disabled={pending}>{t("ph.savePurchase")}</Button>
      </div>
      {msg ? <Alert tone={msg.tone}>{msg.text}</Alert> : null}
    </form>
  );
}

export function ItemForm() {
  const { t } = useI18n();
  const router = useRouter();
  const [v, setV] = useState({ code: "", kind: "MEDICINE", name: "", genericName: "", strength: "", form: "", unit: "tab", hsnCode: "", taxPercent: "0", rxOnly: false, reorderLevel: "0" });
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [pending, start] = useTransition();
  const err = (k: string) => (errors[k]?.[0] ? t(errors[k]![0]!) : undefined);
  return (
    <form className="grid gap-2 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await saveItemAction({ ...v, active: true } as never); if (r.ok) { setV({ ...v, code: "", name: "", genericName: "", strength: "" }); setErrors({}); router.refresh(); } else setErrors(r.error.fieldErrors ?? { code: [r.error.message] }); }); }}>
      <Field id="it-code" label={t("bill.code")} error={err("code")} required><Input id="it-code" value={v.code} onChange={(e) => setV({ ...v, code: e.target.value })} /></Field>
      <Field id="it-name" label={t("common.name")} error={err("name")} required className="sm:col-span-2"><Input id="it-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
      <Field id="it-kind" label={t("patient.kind")}><Select id="it-kind" value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value })}><option value="MEDICINE">{t("ph.medicine")}</option><option value="GENERAL">{t("ph.general")}</option></Select></Field>
      <Field id="it-gen" label={t("ph.generic")}><Input id="it-gen" value={v.genericName} onChange={(e) => setV({ ...v, genericName: e.target.value })} /></Field>
      <Field id="it-str" label={t("ph.strength")}><Input id="it-str" value={v.strength} onChange={(e) => setV({ ...v, strength: e.target.value })} /></Field>
      <Field id="it-hsn" label="HSN" error={err("hsnCode")}><Input id="it-hsn" value={v.hsnCode} onChange={(e) => setV({ ...v, hsnCode: e.target.value })} /></Field>
      <Field id="it-tax" label={t("bill.ratePercent")}><Input id="it-tax" inputMode="decimal" value={v.taxPercent} onChange={(e) => setV({ ...v, taxPercent: e.target.value })} /></Field>
      <Field id="it-re" label={t("ph.reorder")}><Input id="it-re" inputMode="numeric" value={v.reorderLevel} onChange={(e) => setV({ ...v, reorderLevel: e.target.value })} /></Field>
      <label className="inline-flex min-h-11 items-center gap-2"><Checkbox checked={v.rxOnly} onChange={(e) => setV({ ...v, rxOnly: e.target.checked })} />{t("ph.rxOnly")}</label>
      <div className="sm:col-span-3"><Button type="submit" disabled={pending}>{t("common.add")}</Button></div>
    </form>
  );
}

export function SupplierForm() {
  const { t } = useI18n();
  const router = useRouter();
  const [v, setV] = useState({ name: "", phone: "", gstin: "", address: "" });
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [pending, start] = useTransition();
  const err = (k: string) => (errors[k]?.[0] ? t(errors[k]![0]!) : undefined);
  return (
    <form className="grid gap-2 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await createSupplierAction(v as never); if (r.ok) { setV({ name: "", phone: "", gstin: "", address: "" }); setErrors({}); router.refresh(); } else setErrors(r.error.fieldErrors ?? {}); }); }}>
      <Field id="su-name" label={t("common.name")} error={err("name")} required><Input id="su-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
      <Field id="su-phone" label={t("common.phone")} error={err("phone")}><Input id="su-phone" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} /></Field>
      <Field id="su-gstin" label="GSTIN" error={err("gstin")}><Input id="su-gstin" value={v.gstin} onChange={(e) => setV({ ...v, gstin: e.target.value })} /></Field>
      <Field id="su-addr" label={t("patient.address")}><Textarea id="su-addr" value={v.address} onChange={(e) => setV({ ...v, address: e.target.value })} className="min-h-11" /></Field>
      <div className="sm:col-span-2"><Button type="submit" disabled={pending}>{t("common.add")}</Button></div>
    </form>
  );
}
