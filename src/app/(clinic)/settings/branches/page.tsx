import { guardPage } from "@/shared/auth/page";
import { getT } from "@/shared/i18n/server";
import { Badge, PageHeader, Section } from "@/shared/ui/display";
import { BranchForm, StaffBranches } from "./branch-client";

/** Branches and which staff may work in which branch. */
export default async function BranchesPage() {
  const g = await guardPage({ permission: "branch.manage" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { t } = await getT();
  const [branches, staff] = await Promise.all([ctx.services.branches.list(), ctx.services.repos.staff.list({ limit: 200, activeOnly: true })]);
  const extra = await Promise.all(staff.items.map(async (s) => [s.id, await ctx.services.branches.staffBranchIds(s.id)] as const));
  const active = branches.filter((b) => b.active).map((b) => ({ id: b.id, name: b.name }));
  const writable = ctx.tenant.access.mode !== "READ_ONLY";
  return (
    <>
      <PageHeader title={t("menu.branches")} description={t("branch.hint")} />
      <Section title={t("branch.list")} className="mb-4">
        <ul className="mb-3 text-sm">{branches.map((b) => <li key={b.id}><strong>{b.code}</strong> · {b.name} {b.isDefault ? <Badge tone="accent">{t("branch.default")}</Badge> : null} {b.active ? null : <Badge>{t("common.inactive")}</Badge>}</li>)}</ul>
        {writable ? <BranchForm /> : null}
      </Section>
      <Section title={t("branch.staffAccess")}>
        <ul className="divide-y divide-border">
          {staff.items.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="font-medium">{s.name}</span>
              {writable ? <StaffBranches staffId={s.id} homeBranchId={s.branchId} branches={active} selected={extra.find(([id]) => id === s.id)?.[1] ?? []} /> : null}
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}
