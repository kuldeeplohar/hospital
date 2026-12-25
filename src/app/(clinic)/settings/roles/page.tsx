import { MODULES } from "@/modules/registry";
import { guardPage } from "@/shared/auth/page";
import { getT } from "@/shared/i18n/server";
import { PageHeader } from "@/shared/ui/display";
import { RoleEditor } from "./role-editor";

export default async function RolesPage() {
  const g = await guardPage({ permission: "role.manage" });
  if (!g.ok) return g.element;
  const { t } = await getT();
  const roles = await g.ctx.services.staff.listRoles();
  const groups = MODULES.filter((m) => g.ctx.tenant.modules.has(m.key as never)).map((m) => ({ key: m.key, nameKey: m.nameKey, permissions: [...m.permissions] }));
  return (
    <>
      <PageHeader title={t("settings.roles")} />
      <RoleEditor roles={roles.map((r) => ({ id: r.id, key: r.key, name: r.name, permissions: r.permissions, version: r.version }))} groups={groups} />
    </>
  );
}
