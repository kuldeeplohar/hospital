import Link from "next/link";
import { guardPage } from "@/shared/auth/page";
import { ageOn } from "@/shared/dates";
import { getT } from "@/shared/i18n/server";
import { maskPhone } from "@/modules/patients/domain/types";
import { Button } from "@/shared/ui/button";
import { Badge, PageHeader, Table, Td, Th } from "@/shared/ui/display";
import { Input } from "@/shared/ui/form-controls";
import { StateView } from "@/shared/ui/states";

export default async function PatientsPage({ searchParams }: { searchParams: Promise<{ q?: string; cursor?: string }> }) {
  const g = await guardPage({ permission: "patient.view" });
  if (!g.ok) return g.element;
  const { t } = await getT();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.slice(0, 100) : undefined;
  const page = await g.ctx.services.patients.search({ q, cursor: typeof sp.cursor === "string" ? sp.cursor : undefined, limit: 25 });
  return (
    <>
      <PageHeader
        title={t("patient.title")}
        actions={g.ctx.permissions.has("patient.create") ? <Button asChild><Link href="/patients/new">{t("patient.new")}</Link></Button> : null}
      />
      <form role="search" className="mb-4 flex max-w-xl gap-2">
        <label htmlFor="q" className="sr-only">{t("patient.search")}</label>
        <Input id="q" name="q" defaultValue={q} placeholder={t("patient.search")} autoFocus />
        <Button type="submit" variant="secondary">{t("common.search")}</Button>
      </form>
      {page.items.length === 0 ? <StateView kind="empty" /> : (
        <Table>
          <thead><tr><Th>{t("patient.uhid")}</Th><Th>{t("common.name")}</Th><Th>{t("patient.age")}</Th><Th>{t("common.phone")}</Th></tr></thead>
          <tbody>
            {page.items.map((p) => (
              <tr key={p.id}>
                <Td className="font-mono text-sm">{p.uhid}</Td>
                <Td>
                  <Link className="font-medium text-accent underline-offset-4 hover:underline" href={`/patients/${p.id}`}>{p.name}</Link>
                  {p.isUnknown ? <Badge tone="warning" className="ml-2">{t("patient.unknown")}</Badge> : null}
                </Td>
                <Td>{p.dob ? `${ageOn(p.dob)}${p.dobEstimated ? ` (${t("patient.estimated")})` : ""}` : "—"} · {t(`patient.genders.${p.gender}`)}</Td>
                <Td className="tabular-nums">{maskPhone(p.phone)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {page.nextCursor ? <div className="mt-4"><Button asChild variant="secondary"><Link href={`/patients?cursor=${page.nextCursor}${q ? `&q=${encodeURIComponent(q)}` : ""}`}>{t("common.loadMore")}</Link></Button></div> : null}
    </>
  );
}
