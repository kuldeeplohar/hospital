import Link from "next/link";
import { requirePlatformPage } from "@/shared/auth/platform";
import { controlContainer } from "@/shared/control-container";
import { getT } from "@/shared/i18n/server";
import { Button } from "@/shared/ui/button";
import { Badge, PageHeader, Table, Td, Th } from "@/shared/ui/display";
import { Input } from "@/shared/ui/form-controls";
import { StateView } from "@/shared/ui/states";

export default async function AdminHome({ searchParams }: { searchParams: Promise<{ q?: string; cursor?: string }> }) {
  await requirePlatformPage();
  const { t } = await getT();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.slice(0, 100) : undefined;
  const page = await controlContainer().clients.list({ q, cursor: sp.cursor, limit: 25 });
  return (
    <>
      <PageHeader title={t("admin.clients")} actions={<Button asChild><Link href="/admin/clients/new">{t("admin.newClient")}</Link></Button>} />
      <form className="mb-4 flex max-w-md gap-2" role="search">
        <label htmlFor="q" className="sr-only">{t("common.search")}</label>
        <Input id="q" name="q" defaultValue={q} placeholder={t("common.search")} />
        <Button type="submit" variant="secondary">{t("common.search")}</Button>
      </form>
      {page.items.length === 0 ? (
        <StateView kind="empty" />
      ) : (
        <Table>
          <thead>
            <tr><Th>{t("common.name")}</Th><Th>{t("admin.type")}</Th><Th>{t("admin.clientStatus")}</Th><Th>{t("admin.renewalDate")}</Th><Th>{t("admin.domains")}</Th></tr>
          </thead>
          <tbody>
            {page.items.map((c) => (
              <tr key={c.id}>
                <Td><Link className="font-medium text-accent underline-offset-4 hover:underline" href={`/admin/clients/${c.id}`}>{c.name}</Link></Td>
                <Td>{t(`clientTypes.${c.type}`)}</Td>
                <Td><Badge tone={c.status === "ACTIVE" ? "success" : "warning"}>{t(`status.${c.status}`)}</Badge></Td>
                <Td>{c.renewalDate ?? "—"}</Td>
                <Td className="break-all text-sm">{c.primaryHost}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {page.nextCursor ? (
        <div className="mt-4"><Button asChild variant="secondary"><Link href={`/admin?cursor=${page.nextCursor}${q ? `&q=${encodeURIComponent(q)}` : ""}`}>{t("common.loadMore")}</Link></Button></div>
      ) : null}
    </>
  );
}
