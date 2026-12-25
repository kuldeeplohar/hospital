import { notFound } from "next/navigation";
import { currentTenant } from "@/shared/auth/context";
import { createTenantContainer } from "@/shared/container";
import { getT } from "@/shared/i18n/server";
import { Alert, Section } from "@/shared/ui/display";

/** Placeholder room for the mock video provider (development and demos only; no call is made). */
export default async function MockVideoRoom({ params }: { params: Promise<{ room: string }> }) {
  if (process.env.VIDEO_PROVIDER !== "mock") notFound();
  const { room } = await params;
  if (!/^setu-[A-Za-z0-9]{10,60}$/.test(room)) notFound();
  const tenant = await currentTenant();
  if (!tenant) notFound();
  const row = await createTenantContainer(tenant.db).video.roomByName(room);
  if (!row || row.expiresAt <= new Date()) notFound();
  const { t } = await getT();
  return <main className="mx-auto max-w-xl p-6"><Section title={t("video.mockTitle")}><Alert tone="info">{t("video.mockBody")}</Alert></Section></main>;
}
