import Link from "next/link";
import { notFound } from "next/navigation";
import { guardPage } from "@/shared/auth/page";
import { NotFoundError } from "@/shared/errors";
import { getT } from "@/shared/i18n/server";
import { Alert, Badge, PageHeader, Section, Table, Td, Th } from "@/shared/ui/display";
import { Button } from "@/shared/ui/button";
import { ApproveLab, CollectSample, DeliverLab, ResultEntry } from "../lab-client";

export default async function LabOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const g = await guardPage({ permission: "lab.view" });
  if (!g.ok) return g.element;
  const { ctx } = g;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { t } = await getT();
  let order;
  try {
    order = await ctx.services.lab.get(id);
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
  const patient = await ctx.services.patients.get(order.patientId);
  const can = (p: string) => ctx.permissions.has(p) && ctx.tenant.access.mode !== "READ_ONLY";
  const approved = order.status === "APPROVED";
  return (
    <>
      <PageHeader
        title={<>{order.number} <Badge tone={approved ? "success" : "info"}>{t(`lab.status.${order.status}`)}</Badge></>}
        description={<><Link className="text-accent underline" href={`/patients/${patient.id}`}>{patient.name}</Link> · {patient.uhid}</>}
        actions={<Button asChild variant="secondary"><a href={`/api/pdf/lab/${order.id}`} target="_blank" rel="noreferrer">{t("rx.pdf")}</a></Button>}
      />
      {!approved ? <Alert tone="warning" className="mb-4">{t("lab.notApprovedNote")}</Alert> : null}
      {!approved && can("lab.sample") ? <Section title={t("lab.collect")} className="mb-4"><CollectSample orderId={order.id} tests={order.tests.filter((x) => !x.sampleId).map((x) => ({ id: x.id, name: x.testName }))} /></Section> : null}
      <Section title={t("lab.results")} className="mb-4">
        <Table>
          <thead><tr><Th>{t("lab.test")}</Th><Th>{t("lab.result")}</Th><Th>{t("lab.range")}</Th><Th>{t("lab.sample")}</Th></tr></thead>
          <tbody>
            {order.tests.map((x) => {
              const critical = x.result && (x.result.flag === "CRITICAL_LOW" || x.result.flag === "CRITICAL_HIGH");
              return (
                <tr key={x.id} className={critical ? "bg-danger-soft" : undefined}>
                  <Td>{x.testName}{x.unit ? <span className="text-sm text-muted-foreground"> ({x.unit})</span> : null}</Td>
                  <Td>
                    {x.result ? <span className={critical ? "font-bold text-danger" : ""}>{x.result.valueNumber ?? x.result.valueText} {x.result.flag !== "NORMAL" ? <Badge tone={critical ? "danger" : "warning"}>{x.result.flag}</Badge> : null}</span> : null}
                    {!approved && can("lab.result") && x.sampleId ? <ResultEntry orderTestId={x.id} valueType={x.valueType} options={x.options} critical={!!critical && !x.result?.criticalAckAt} /> : null}
                    {critical && x.result?.criticalAckAt ? <span className="ml-2 text-sm">{t("lab.acked")}</span> : null}
                  </Td>
                  <Td className="text-sm">{x.range ? `${x.range.low ?? ""}–${x.range.high ?? ""}` : "—"}</Td>
                  <Td className="font-mono text-sm">{order.samples.find((s) => s.id === x.sampleId)?.barcode ?? "—"}</Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </Section>
      {!approved && can("lab.approve") ? <ApproveLab orderId={order.id} version={order.version} /> : null}
      {approved ? <DeliverLab orderId={order.id} /> : null}
    </>
  );
}
