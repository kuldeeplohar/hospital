import { guardPage } from "@/shared/auth/page";
import { getT } from "@/shared/i18n/server";
import { PageHeader, Section } from "@/shared/ui/display";
import { BookClient } from "./book-client";

export default async function NewAppointmentPage({ searchParams }: { searchParams: Promise<{ patientId?: string }> }) {
  const g = await guardPage({ permission: "appointment.create", write: true });
  if (!g.ok) return g.element;
  const { t } = await getT();
  const sp = await searchParams;
  const doctors = await g.ctx.services.schedule.listDoctors({ activeOnly: true });
  const preset = sp.patientId && /^[0-9a-f-]{36}$/i.test(sp.patientId) ? await g.ctx.services.repos.patients.findById(sp.patientId) : null;
  return (
    <>
      <PageHeader title={t("appt.new")} />
      <Section>
        <BookClient doctors={doctors.map((d) => ({ id: d.id, name: d.name, specialization: d.specialization }))} preset={preset ? { id: preset.id, name: preset.name, uhid: preset.uhid } : null} />
      </Section>
    </>
  );
}
