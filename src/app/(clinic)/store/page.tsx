import Link from "next/link";
import { guardPage } from "@/shared/auth/page";
import { formatDate, formatIstDateTime, istDate } from "@/shared/dates";
import { getT } from "@/shared/i18n/server";
import { formatPaise } from "@/shared/money";
import { Badge, PageHeader, Section } from "@/shared/ui/display";
import { AmbulanceForm, BloodUnitForm, DiscardBlood, DispatchForm, EquipmentForm, IssueBloodForm, ServiceForm, TripActions } from "./store-client";

const eqTone = (s: string) => (s === "OK" ? "success" : s === "SERVICE_DUE" ? "warning" : "danger") as "success" | "warning" | "danger";

/** Hospital services: blood bank, ambulance, diet kitchen list and equipment service. */
export default async function StorePage() {
  const g = await guardPage({ permission: "store.view" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { t, locale } = await getT();
  const writable = ctx.tenant.access.mode !== "READ_ONLY";
  const can = (p: string) => ctx.permissions.has(p) && writable;
  const today = istDate();
  const ipdOn = ctx.tenant.modules.has("ipd");
  const [blood, ambulances, trips, equipment, active, wards] = await Promise.all([
    ctx.services.store.bloodStock(), ctx.services.store.ambulances(), ctx.services.store.trips(30), ctx.services.store.equipment(),
    ipdOn ? ctx.services.ipd.active(ctx.actor.branchId) : Promise.resolve([]), ipdOn ? ctx.services.ipd.wards(ctx.actor.branchId) : Promise.resolve([]),
  ]);
  const diets = await ctx.services.store.activeDiets(active.map((a) => a.id));
  const patients = await ctx.services.repos.patients.findManyByIds([...active.map((a) => a.patientId), ...trips.flatMap((x) => (x.patientId ? [x.patientId] : []))]);
  const pname = (id: string | null) => patients.find((p) => p.id === id)?.name ?? "";
  const bedLabel = (a: (typeof active)[number]) => {
    const stay = a.stays.find((s) => !s.endAt);
    for (const w of wards) for (const b of w.beds) if (b.id === stay?.bedId) return `${w.name} · ${b.code}`;
    return "";
  };
  const busy = new Set(trips.filter((x) => x.status === "DISPATCHED").map((x) => x.ambulanceId));
  const stockSummary = new Map<string, number>();
  for (const u of blood) if (u.status === "AVAILABLE" && u.expiresOn >= today) stockSummary.set(`${u.bloodGroup} ${u.component}`, (stockSummary.get(`${u.bloodGroup} ${u.component}`) ?? 0) + 1);
  return (
    <>
      <PageHeader title={t("menu.store")} />
      <Section title={t("store.bloodBank")} className="mb-4">
        <p className="mb-2 flex flex-wrap gap-2 text-sm">{[...stockSummary].map(([k, n]) => <Badge key={k} tone="accent">{k}: {n}</Badge>)}{stockSummary.size === 0 ? <span className="text-muted-foreground">{t("store.noStock")}</span> : null}</p>
        <ul className="mb-3 divide-y divide-border text-sm">
          {blood.map((u) => (
            <li key={u.id} className="py-2">
              <span className="flex flex-wrap items-center gap-2">
                <strong>{u.unitNumber}</strong> {u.bloodGroup} · {t(`store.components.${u.component}`)} · {t("store.expiresOn")} {formatDate(u.expiresOn, locale)}
                {u.expiresOn < today ? <Badge tone="danger">{t("store.expired")}</Badge> : null}
              </span>
              {can("bloodbank.manage") ? <div className="mt-1 flex flex-wrap items-start gap-2">{u.expiresOn >= today ? <IssueBloodForm unitId={u.id} version={u.version} /> : null}<DiscardBlood unitId={u.id} version={u.version} /></div> : null}
            </li>
          ))}
        </ul>
        {can("bloodbank.manage") ? <BloodUnitForm /> : null}
      </Section>
      <Section title={t("store.ambulances")} className="mb-4">
        <ul className="mb-2 text-sm">{ambulances.map((a) => <li key={a.id}>{a.regNumber} · {t(`store.ambulanceKinds.${a.kind}`)} · {busy.has(a.id) ? <Badge tone="warning">{t("store.onTrip")}</Badge> : <Badge tone="success">{t("store.free")}</Badge>}</li>)}</ul>
        {can("ambulance.manage") ? (
          <>
            <div className="mb-3"><DispatchForm ambulances={ambulances.filter((a) => a.active && !busy.has(a.id)).map((a) => ({ id: a.id, name: a.regNumber }))} /></div>
            <AmbulanceForm />
          </>
        ) : null}
        <h3 className="mt-4 font-semibold">{t("store.trips")}</h3>
        <ul className="divide-y divide-border text-sm">
          {trips.map((x) => (
            <li key={x.id} className="py-2">
              <strong>{x.number}</strong> · {ambulances.find((a) => a.id === x.ambulanceId)?.regNumber} · {x.pickup} → {x.dropAt} {x.patientId ? `· ${pname(x.patientId)}` : ""} · {formatIstDateTime(x.dispatchedAt, locale)} · <Badge>{t(`store.tripStatus.${x.status}`)}</Badge>{x.chargePaise ? ` · ${formatPaise(x.chargePaise)}` : ""}
              {x.status === "DISPATCHED" && can("ambulance.manage") ? <TripActions tripId={x.id} version={x.version} hasPatient={!!x.patientId} /> : null}
            </li>
          ))}
        </ul>
      </Section>
      {ipdOn ? (
        <Section title={t("store.kitchen")} className="mb-4">
          {active.length === 0 ? <p className="text-sm text-muted-foreground">{t("common.none")}</p> : (
            <ul className="text-sm">
              {active.map((a) => {
                const d = diets.find((x) => x.admissionId === a.id);
                return <li key={a.id}>{bedLabel(a)} · <Link className="text-accent underline" href={`/ipd/${a.id}`}>{pname(a.patientId)}</Link> · {d ? <><Badge tone={d.dietType === "NBM" ? "danger" : "info"}>{t(`store.diets.${d.dietType}`)}</Badge>{d.notes ? ` ${d.notes}` : ""}</> : <span className="text-muted-foreground">{t("store.noDiet")}</span>}</li>;
              })}
            </ul>
          )}
        </Section>
      ) : null}
      <Section title={t("store.equipment")}>
        <ul className="mb-3 divide-y divide-border text-sm">
          {equipment.map((e) => (
            <li key={e.id} className="py-2">
              <span className="flex flex-wrap items-center gap-2"><strong>{e.assetTag}</strong> {e.name}{e.location ? ` · ${e.location}` : ""} · {t("store.nextService")} {formatDate(e.nextServiceOn, locale)} <Badge tone={eqTone(e.status)}>{t(`store.eqStatus.${e.status}`)}</Badge></span>
              {can("equipment.manage") ? <ServiceForm equipmentId={e.id} version={e.version} outOfOrder={e.status === "OUT_OF_ORDER"} /> : null}
            </li>
          ))}
        </ul>
        {can("equipment.manage") ? <EquipmentForm /> : null}
      </Section>
    </>
  );
}
