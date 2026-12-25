import Link from "next/link";
import { guardPage } from "@/shared/auth/page";
import { formatIstDateTime, istDate, istToUtc } from "@/shared/dates";
import { getT } from "@/shared/i18n/server";
import { AutoRefresh } from "@/shared/ui/auto-refresh";
import { Badge, PageHeader, Section } from "@/shared/ui/display";
import { ErRegisterForm } from "./emergency-client";
import { triageTone } from "./triage";

/** Emergency board: untriaged first, then by severity. Refreshes itself. */
export default async function EmergencyPage() {
  const g = await guardPage({ permission: "emergency.view" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { t, locale } = await getT();
  const [board, closed] = await Promise.all([ctx.services.emergency.board(ctx.actor.branchId), ctx.services.emergency.closedSince(istToUtc(istDate(), 0))]);
  const patients = await ctx.services.repos.patients.findManyByIds([...board, ...closed].map((c) => c.patientId));
  const name = (id: string) => patients.find((p) => p.id === id);
  const canRegister = ctx.permissions.has("emergency.triage") && ctx.tenant.access.mode !== "READ_ONLY";
  return (
    <>
      <PageHeader title={t("menu.emergency")} description={t("er.boardHint")} />
      <AutoRefresh seconds={30} />
      {canRegister ? <Section title={t("er.newCase")} className="mb-4"><ErRegisterForm /></Section> : null}
      <Section title={`${t("er.board")} (${board.length})`} className="mb-4">
        {board.length === 0 ? <p className="text-sm text-muted-foreground">{t("common.none")}</p> : (
          <ul className="divide-y divide-border">
            {board.map((c) => {
              const p = name(c.patientId);
              return (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="flex flex-wrap items-center gap-2">
                    <Badge tone={triageTone(c.triageLevel)}>{c.triageLevel ? t(`er.levels.${c.triageLevel}`) : t("er.notTriaged")}</Badge>
                    <Link className="font-semibold text-accent underline" href={`/emergency/${c.id}`}>{c.number}</Link>
                    <span>{p?.name}</span>
                    {p?.isUnknown ? <Badge tone="warning">{t("patient.unknown")}</Badge> : null}
                    <span className="text-sm text-muted-foreground">{c.complaint ?? ""}</span>
                  </span>
                  <span className="text-sm text-muted-foreground">{t(`er.status.${c.status}`)} · {formatIstDateTime(c.arrivedAt, locale)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </Section>
      <Section title={t("er.closedToday")}>
        {closed.length === 0 ? <p className="text-sm text-muted-foreground">{t("common.none")}</p> : (
          <ul className="text-sm">{closed.map((c) => <li key={c.id}><Link className="text-accent underline" href={`/emergency/${c.id}`}>{c.number}</Link> · {name(c.patientId)?.name} · {t(`er.outcomes.${c.outcome}`)}</li>)}</ul>
        )}
      </Section>
    </>
  );
}
