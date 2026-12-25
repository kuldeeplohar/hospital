import { guardPage } from "@/shared/auth/page";
import { getT } from "@/shared/i18n/server";
import { Badge, PageHeader, Section, Table, Td, Th } from "@/shared/ui/display";
import { StateView } from "@/shared/ui/states";
import { StaffCreateForm, StaffEditRow } from "./staff-forms";

export default async function StaffPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const g = await guardPage({ permission: "staff.view" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { t } = await getT();
  const sp = await searchParams;
  const [page, roles] = await Promise.all([
    ctx.services.staff.list({ q: sp.q?.slice(0, 100), limit: 100 }),
    ctx.services.staff.listRoles(),
  ]);
  const canManage = ctx.permissions.has("staff.manage") && ctx.tenant.access.mode !== "READ_ONLY";
  const roleOptions = roles.map((r) => ({ id: r.id, name: r.name, key: r.key }));
  return (
    <>
      <PageHeader title={t("settings.staffTitle")} />
      {canManage ? <Section title={t("settings.addStaff")} className="mb-4"><StaffCreateForm roles={roleOptions} /></Section> : null}
      {page.items.length === 0 ? <StateView kind="empty" /> : (
        <Table>
          <thead><tr><Th>{t("common.name")}</Th><Th>{t("common.email")}</Th><Th>{t("settings.roles")}</Th><Th>{t("common.status")}</Th>{canManage ? <Th>{t("common.actions")}</Th> : null}</tr></thead>
          <tbody>
            {page.items.map((s) => (
              <tr key={s.id}>
                <Td className="font-medium">{s.name}</Td>
                <Td className="break-all text-sm">{s.email}</Td>
                <Td>{s.roles.map((r) => <Badge key={r.id} className="mr-1">{r.name}</Badge>)}</Td>
                <Td><Badge tone={s.active ? "success" : "neutral"}>{s.active ? t("common.active") : t("common.inactive")}</Badge></Td>
                {canManage ? <Td><StaffEditRow staff={{ id: s.id, version: s.version, name: s.name, phone: s.phone ?? "", active: s.active, roleIds: s.roles.map((r) => r.id) }} roles={roleOptions} /></Td> : null}
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </>
  );
}
