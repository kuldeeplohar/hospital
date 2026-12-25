import { redirect } from "next/navigation";
import { guardPage } from "@/shared/auth/page";
import { getT } from "@/shared/i18n/server";
import { PageHeader, Section } from "@/shared/ui/display";
import { NewBillClient } from "./new-bill-client";

export default async function NewBillPage({ searchParams }: { searchParams: Promise<{ encounterId?: string; patientId?: string }> }) {
  const g = await guardPage({ permission: "invoice.create", write: true });
  if (!g.ok) return g.element;
  const { t } = await getT();
  const sp = await searchParams;
  const encounterId = sp.encounterId && /^[0-9a-f-]{36}$/i.test(sp.encounterId) ? sp.encounterId : undefined;
  if (encounterId) {
    const enc = await g.ctx.services.opd.encounter(encounterId);
    if (enc) {
      const inv = await g.ctx.services.billing.createDraft(g.ctx.actor, { patientId: enc.patientId, encounterId, idempotencyKey: `enc-${encounterId.replace(/-/g, "")}` });
      redirect(`/billing/${inv.id}`);
    }
  }
  return (
    <>
      <PageHeader title={t("bill.new")} />
      <Section><NewBillClient /></Section>
    </>
  );
}
