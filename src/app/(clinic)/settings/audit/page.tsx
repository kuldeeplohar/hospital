import Link from "next/link";
import { guardPage } from "@/shared/auth/page";
import { formatIstDateTime } from "@/shared/dates";
import { getT } from "@/shared/i18n/server";
import { Button } from "@/shared/ui/button";
import { PageHeader, Table, Td, Th } from "@/shared/ui/display";
import { StateView } from "@/shared/ui/states";

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ cursor?: string; entity?: string }> }) {
  const g = await guardPage({ permission: "audit.view" });
  if (!g.ok) return g.element;
  const { t, locale } = await getT();
  const sp = await searchParams;
  const entity = sp.entity && /^[A-Za-z]{1,40}$/.test(sp.entity) ? sp.entity : undefined;
  const page = await g.ctx.services.repos.audit.list({ cursor: sp.cursor, entity, limit: 50 });
  return (
    <>
      <PageHeader title={t("settings.audit")} />
      {page.items.length === 0 ? <StateView kind="empty" /> : (
        <Table>
          <thead><tr><Th>{t("settings.auditWhen")}</Th><Th>{t("settings.auditWho")}</Th><Th>{t("settings.auditWhat")}</Th><Th>{t("common.reason")}</Th></tr></thead>
          <tbody>
            {page.items.map((a) => (
              <tr key={a.id}>
                <Td className="whitespace-nowrap text-sm">{formatIstDateTime(a.createdAt, locale)}</Td>
                <Td className="text-sm">{a.actorName}</Td>
                <Td><span className="font-mono text-sm">{a.action}</span> <span className="text-sm text-muted-foreground">{a.entity}</span></Td>
                <Td className="text-sm">{a.reason}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {page.nextCursor ? <div className="mt-4"><Button asChild variant="secondary"><Link href={`/settings/audit?cursor=${page.nextCursor}${entity ? `&entity=${entity}` : ""}`}>{t("common.loadMore")}</Link></Button></div> : null}
    </>
  );
}
