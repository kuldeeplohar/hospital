import { notFound } from "next/navigation";
import { MODULES } from "@/modules/registry";
import { requirePlatformPage } from "@/shared/auth/platform";
import { controlContainer } from "@/shared/control-container";
import { NotFoundError } from "@/shared/errors";
import { env } from "@/shared/env";
import { getT } from "@/shared/i18n/server";
import { Alert, Badge, PageHeader } from "@/shared/ui/display";
import { ClientEditor } from "./client-editor";
import { SupportRequest } from "./support-request";

export default async function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePlatformPage();
  const { id } = await params;
  const { t } = await getT();
  let client;
  try {
    client = await controlContainer().clients.get(id);
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
  const enabled = new Set<string>(client.enabledModules);
  const proto = new URL(env().APP_URL).protocol;
  const port = new URL(env().APP_URL).port;
  return (
    <>
      <PageHeader
        title={client.name}
        description={<>{t(`clientTypes.${client.type}`)} · <Badge tone={client.access.mode === "FULL" ? "success" : "warning"}>{t(`access.${client.access.mode}`)}</Badge></>}
      />
      <Alert tone="info" className="mb-4">{t("admin.noPatientAccess")}</Alert>
      <p className="mb-4 text-sm">
        {t("admin.domains")}:{" "}
        {client.domains.map((d) => (
          <a key={d} className="mr-3 break-all text-accent underline" href={`${proto}//${d}${port ? `:${port}` : ""}/login`}>{d}</a>
        ))}
      </p>
      <ClientEditor
        client={{ id: client.id, version: client.version, name: client.name, type: client.type, plan: client.plan, renewalDate: client.renewalDate, noticeDays: client.noticeDays, status: client.status }}
        modules={MODULES.map((m) => ({ key: m.key, number: m.number, nameKey: m.nameKey, enabled: enabled.has(m.key), alwaysOn: !!m.alwaysOn }))}
      />
      <SupportRequest clientId={client.id} />
    </>
  );
}
