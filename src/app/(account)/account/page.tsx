import Link from "next/link";
import { headers } from "next/headers";
import { auth } from "@/shared/auth/auth";
import { currentSession, currentUser, requestMeta } from "@/shared/auth/context";
import { formatIstDateTime } from "@/shared/dates";
import { getT } from "@/shared/i18n/server";
import { homePathForHost } from "@/shared/tenancy/home";
import { Button } from "@/shared/ui/button";
import { Badge, PageHeader, Section } from "@/shared/ui/display";
import { AccountForms, SessionRow, SignOutOthers } from "./account-forms";

export default async function AccountPage() {
  const { t, locale } = await getT();
  const [user, session, meta] = await Promise.all([currentUser(), currentSession(), requestMeta()]);
  const home = homePathForHost(meta.host);
  const sessions = await auth().api.listSessions({ headers: await headers() });
  return (
    <>
      <PageHeader title={t("auth.accountTitle")} description={user ? `${user.name} · ${user.email}` : undefined} actions={<Button asChild variant="secondary"><Link href={home}>{t(home === "/admin" ? "admin.title" : "menu.dashboard")}</Link></Button>} />
      <div className="grid gap-4">
        <Section title={t("auth.twoFactorTitle")} actions={<Button asChild variant="secondary" size="sm"><Link href="/account/security">{t("common.edit")}</Link></Button>}>
          <Badge tone={user?.twoFactorEnabled ? "success" : "warning"}>{user?.twoFactorEnabled ? t("common.enabled") : t("common.disabled")}</Badge>
        </Section>
        <Section title={t("auth.sessionsTitle")} actions={<SignOutOthers />}>
          <ul className="divide-y divide-border">
            {sessions.map((s) => (
              <SessionRow
                key={s.id}
                id={s.id}
                current={s.id === session?.session.id}
                label={`${(s.userAgent ?? "Unknown device").slice(0, 80)}`}
                when={`${t("auth.lastActive")}: ${formatIstDateTime(new Date(s.updatedAt), locale)}`}
              />
            ))}
          </ul>
        </Section>
        <Section title={t("auth.changePassword")}><AccountForms /></Section>
      </div>
    </>
  );
}
