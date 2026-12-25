import type { Actor } from "@/modules/core/domain/types";
import type { CoreRepositories } from "@/modules/core/repositories/core.repository";
import type { MessagingService } from "@/modules/whatsapp/services/messaging.service";
import type { SettingsService } from "@/modules/core/services/settings.service";
import { BlockedError, NotFoundError } from "@/shared/errors";
import type { UnitOfWork } from "@/shared/uow";
import type { LeadsRepository } from "../repositories/leads.repository";

type Repos = Pick<CoreRepositories, "audit"> & { leads: LeadsRepository };

const NEXT: Record<string, string[]> = { NEW: ["CONTACTED", "CONVERTED", "LOST"], CONTACTED: ["CONVERTED", "LOST"], CONVERTED: [], LOST: ["CONTACTED"] };

export class LeadsService {
  constructor(private readonly repos: Repos, private readonly uow: UnitOfWork<Repos>, private readonly messaging: MessagingService, private readonly settings: SettingsService) {}

  list(status?: string) {
    return this.repos.leads.list(status);
  }
  packages(activeOnly = false) {
    return this.repos.leads.packages(activeOnly);
  }

  async create(actor: Actor, input: { name: string; phone?: string; source: string; interest?: string; notes?: string; followUpDate?: string }) {
    return this.uow.run(async (r) => {
      const l = await r.leads.create({ branchId: actor.branchId, name: input.name, phone: input.phone ?? null, source: input.source, interest: input.interest ?? null, notes: input.notes ?? null, followUpDate: input.followUpDate ?? null }, actor.id);
      await r.audit.append(actor, { action: "lead.create", entity: "Lead", entityId: l.id });
      return l;
    });
  }

  async update(actor: Actor, input: { leadId: string; version: number; status?: string; notes?: string; followUpDate?: string; patientId?: string }) {
    return this.uow.run(async (r) => {
      const l = await r.leads.find(input.leadId);
      if (!l) throw new NotFoundError("lead");
      if (input.status && input.status !== l.status && !NEXT[l.status]?.includes(input.status)) throw new BlockedError("INVALID_TRANSITION", "v.appointment.invalidTransition");
      const after = await r.leads.update(l.id, input.version, { status: input.status, notes: input.notes, followUpDate: input.followUpDate, patientId: input.patientId });
      await r.audit.append(actor, { action: "lead.update", entity: "Lead", entityId: l.id, before: { status: l.status }, after: { status: after.status } });
      return after;
    });
  }

  async createPackage(actor: Actor, input: { name: string; description?: string; price: number; services: string[] }) {
    return this.uow.run(async (r) => {
      const p = await r.leads.createPackage({ name: input.name, description: input.description ?? null, pricePaise: input.price, services: input.services }, actor.id);
      await r.audit.append(actor, { action: "package.create", entity: "TreatmentPackage", entityId: p.id });
      return p;
    });
  }

  /** Review requests go only to patients with marketing consent (checked again by the outbox). */
  async sendReviewRequests(date: string) {
    const site = await this.settings.get("website");
    const profile = await this.settings.get("clinic.profile");
    const link = site.reviewUrl ?? profile.mapUrl;
    if (!link) return { queued: 0 };
    const targets = await this.repos.leads.visitedWithMarketingConsent(date);
    let queued = 0;
    for (const p of targets) {
      await this.uow.run((r) => this.messaging.enqueueTemplate(r, { branchId: null, kind: "review", toPhone: p.phone, patientId: p.patientId, template: "review_request", language: "en", variables: [profile.displayName, link], dedupeKey: `review:${p.patientId}:${date}` }));
      queued++;
    }
    return { queued };
  }
}
