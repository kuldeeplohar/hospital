import { guardPage } from "@/shared/auth/page";
import { getT } from "@/shared/i18n/server";
import { Badge, PageHeader, Section } from "@/shared/ui/display";
import { Select } from "@/shared/ui/form-controls";
import { Button } from "@/shared/ui/button";
import { StateView } from "@/shared/ui/states";
import { AutoRefresh } from "@/shared/ui/auto-refresh";
import { QueueActions } from "./queue-actions";

export default async function OpdPage({ searchParams }: { searchParams: Promise<{ doctorId?: string }> }) {
  const g = await guardPage({ permission: "opd.view" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { t } = await getT();
  const sp = await searchParams;
  const doctors = await ctx.services.schedule.listDoctors({ activeOnly: true });
  const ownDoctor = ctx.staff ? await ctx.services.schedule.doctorForStaff(ctx.staff.id) : null;
  const doctorId = sp.doctorId && /^[0-9a-f-]{36}$/i.test(sp.doctorId) ? sp.doctorId : ownDoctor?.id;
  const queue = await ctx.services.opd.queue({ doctorId, branchId: ctx.actor.branchId });
  const canManage = ctx.permissions.has("opd.queue.manage") && ctx.tenant.access.mode !== "READ_ONLY";
  const canVitals = ctx.permissions.has("vitals.record") && ctx.tenant.access.mode !== "READ_ONLY";
  const canConsult = ctx.permissions.has("prescription.write") && ctx.tenant.modules.has("prescriptions");
  return (
    <>
      <AutoRefresh seconds={20} />
      <PageHeader title={t("opd.title")} />
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <div>
          <label htmlFor="doctorId" className="mb-1 block text-sm font-semibold">{t("appt.doctor")}</label>
          <Select id="doctorId" name="doctorId" defaultValue={doctorId ?? ""} className="w-auto"><option value="">{t("appt.allDoctors")}</option>{doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>
        </div>
        <Button type="submit" variant="secondary">{t("common.search")}</Button>
      </form>
      {queue.length === 0 ? <StateView kind="empty" body={t("opd.empty")} /> : (
        <div className="grid gap-3">
          {queue.map((q) => (
            <Section key={q.id} className={q.priority === "EMERGENCY" ? "border-2 border-danger" : undefined}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="rounded-md bg-accent px-3 py-1 text-xl font-bold text-accent-foreground tabular-nums">{q.label}</span>
                  <div>
                    <p className="font-semibold">{q.patientName} <span className="font-mono text-sm text-muted-foreground">{q.patientUhid}</span></p>
                    <p className="text-sm text-muted-foreground">{q.doctorName}{q.room ? ` · ${t("doctor.room")} ${q.room}` : ""}</p>
                  </div>
                  <Badge tone={q.status === "IN_CONSULTATION" ? "success" : q.status === "CALLED" ? "info" : q.status === "SKIPPED" ? "warning" : "neutral"}>{t(`opd.status.${q.status}`)}</Badge>
                  {q.priority === "EMERGENCY" ? <Badge tone="danger">{t("opd.emergency")}</Badge> : null}
                  {q.hasVitals ? <Badge tone="accent">{t("patient.vitals")} ✓</Badge> : null}
                </div>
                <QueueActions token={{ id: q.id, version: q.version, status: q.status, patientId: q.patientId, encounterId: q.encounterId }} canManage={canManage} canVitals={canVitals} canConsult={canConsult} />
              </div>
            </Section>
          ))}
        </div>
      )}
    </>
  );
}
