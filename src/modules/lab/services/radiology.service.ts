import type { Actor } from "@/modules/core/domain/types";
import type { CoreRepositories } from "@/modules/core/repositories/core.repository";
import type { BillingService } from "@/modules/billing/services/billing.service";
import type { OpdService } from "@/modules/opd/services/opd.service";
import { istDate } from "@/shared/dates";
import { BlockedError, ForbiddenError, NotFoundError } from "@/shared/errors";
import type { UnitOfWork } from "@/shared/uow";
import type { LabRepository } from "../repositories/lab.repository";
import type { ReportDeliveryPort } from "./lab.service";

type Repos = Pick<CoreRepositories, "audit" | "counters"> & { lab: LabRepository };

/** Radiology: orders, image/file upload (DICOM allowed with its own limit), report, approval, delivery. */
export class RadiologyService {
  private delivery: ReportDeliveryPort | null = null;
  constructor(private readonly repos: Repos, private readonly uow: UnitOfWork<Repos & Record<string, unknown>>, private readonly billing: BillingService, private readonly opd: OpdService) {}

  connectDelivery(p: ReportDeliveryPort) {
    this.delivery = p;
  }

  list(limit = 50) {
    return this.repos.lab.listRadiology(limit);
  }

  async get(id: string) {
    const r = await this.repos.lab.findRadiology(id);
    if (!r) throw new NotFoundError("radiologyOrder");
    return r;
  }

  async order(actor: Actor, input: { patientId: string; encounterId?: string; modality: string; studyName: string; price: number }) {
    return this.uow.run(async (r) => {
      const encounterId = input.encounterId ?? (await this.opd.openEncounterInTx(r, actor, { patientId: input.patientId })).id;
      const year = istDate().slice(0, 4);
      const number = `RAD-${year}-${String(await r.counters.next("rad-order", year)).padStart(6, "0")}`;
      const o = await r.lab.createRadiology({ branchId: actor.branchId, number, patientId: input.patientId, encounterId, modality: input.modality, studyName: input.studyName, pricePaise: input.price }, actor.id);
      if (input.price > 0) await this.billing.addChargeInTx(r, actor, { encounterId, patientId: input.patientId, category: "RADIOLOGY", description: `${input.modality}: ${input.studyName}`, quantity: 1, unitPricePaise: input.price, sourceType: "radiology.order", sourceId: o.id });
      await r.audit.append(actor, { action: "radiology.order", entity: "RadiologyOrder", entityId: o.id, after: { number } });
      return { id: o.id, number };
    });
  }

  async addFile(actor: Actor, input: { orderId: string; fileKey: string; fileName: string; mimeType: string; sizeBytes: number }) {
    const o = await this.get(input.orderId);
    if (o.status === "APPROVED") throw new BlockedError("ORDER_APPROVED", "errors.immutable");
    await this.uow.run(async (r) => {
      await r.lab.addRadiologyFile(input, actor.id);
      if (o.status === "ORDERED") await r.lab.updateRadiology(o.id, o.version, { status: "UPLOADED" });
      await r.audit.append(actor, { action: "radiology.upload", entity: "RadiologyOrder", entityId: o.id, after: { fileName: input.fileName } });
    });
  }

  async report(actor: Actor, input: { orderId: string; version: number; reportText: string }) {
    const o = await this.get(input.orderId);
    if (o.status === "APPROVED") throw new BlockedError("ORDER_APPROVED", "errors.immutable");
    await this.uow.run(async (r) => {
      await r.lab.updateRadiology(o.id, input.version, { status: "REPORTED", reportText: input.reportText, reportedBy: actor.id });
      await r.audit.append(actor, { action: "radiology.report", entity: "RadiologyOrder", entityId: o.id });
    });
  }

  async approve(actor: Actor, input: { orderId: string; version: number }) {
    if (!actor.permissions.has("radiology.report")) throw new ForbiddenError("v.lab.notAuthorised", "NOT_AUTHORISED");
    const o = await this.get(input.orderId);
    if (!o.reportText) throw new BlockedError("NO_REPORT", "v.lab.resultsMissing");
    await this.uow.run(async (r) => {
      await r.lab.updateRadiology(o.id, input.version, { status: "APPROVED", approvedBy: actor.id, approvedAt: new Date() });
      await r.audit.append(actor, { action: "radiology.approve", entity: "RadiologyOrder", entityId: o.id });
    });
  }

  async deliver(actor: Actor, input: { orderId: string; channel: "WHATSAPP" | "PRINT" | "LINK" }) {
    const o = await this.get(input.orderId);
    if (o.status !== "APPROVED") throw new BlockedError("NOT_APPROVED", "v.lab.notApproved");
    await this.uow.run(async (r) => {
      await r.lab.recordDelivery("RADIOLOGY", o.id, input.channel, actor.id);
      if (input.channel === "WHATSAPP") await this.delivery?.deliver(r, { kind: "RADIOLOGY", orderId: o.id, patientId: o.patientId, number: o.number });
      await r.audit.append(actor, { action: "radiology.deliver", entity: "RadiologyOrder", entityId: o.id, after: { channel: input.channel } });
    });
  }
}
