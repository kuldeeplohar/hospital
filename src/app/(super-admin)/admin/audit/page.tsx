import Link from "next/link";
import { requirePlatformPage } from "@/shared/auth/platform";
import { controlContainer } from "@/shared/control-container";
import { formatIstDateTime } from "@/shared/dates";
import { getT } from "@/shared/i18n/server";
import { Button } from "@/shared/ui/button";
import { PageHeader, Table, Td, Th } from "@/shared/ui/display";
import { StateView } from "@/shared/ui/states";

export default async function PlatformAuditPage({ searchParams }: { searchParams: Promise<{ cursor?: string }> }) {
  await requirePlatformPage();
  const { t, locale } = await getT();
  const sp = await searchParams;
  const page = await controlContainer().repos.audit.list({ cursor: sp.cursor && /^\d+$/.test(sp.cursor) ? sp.cursor : undefined, limit: 50 });
  return (
    <>
      <PageHeader title={t("menu.platformAudit")} />
      {page.items.length === 0 ? <StateView kind="empty" /> : (
        <Table>
          <thead><tr><Th>{t("settings.auditWhen")}</Th><Th>{t("settings.auditWho")}</Th><Th>{t("settings.auditWhat")}</Th><Th>{t("common.reason")}</Th></tr></thead>
          <tbody>
            {page.items.map((a) => (
              <tr key={a.id}>
                <Td className="whitespace-nowrap text-sm">{formatIstDateTime(a.createdAt, locale)}</Td>
                <Td className="text-sm">{a.actorId ?? "system"}</Td>
                <Td><span className="font-mono text-sm">{a.action}</span> <span className="text-sm text-muted-foreground">{a.entity} {a.entityId}</span></Td>
                <Td className="text-sm">{a.reason}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {page.nextCursor ? <div className="mt-4"><Button asChild variant="secondary"><Link href={`/admin/audit?cursor=${page.nextCursor}`}>{t("common.loadMore")}</Link></Button></div> : null}
    </>
  );
}
