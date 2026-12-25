import type { TenantDbOrTx } from "@/shared/db/tenant";
import { dateToDb, dbToDate } from "@/shared/dates";
import { StaleVersionError } from "@/shared/errors";
import type { LeadRow, LeadsRepository } from "./leads.repository";

const toLead = (r: { id: string; name: string; phone: string | null; source: string; interest: string | null; status: string; notes: string | null; followUpDate: Date | null; patientId: string | null; version: number; createdAt: Date }): LeadRow => ({ ...r, followUpDate: r.followUpDate ? dbToDate(r.followUpDate) : null });

export class PrismaLeadsRepository implements LeadsRepository {
  constructor(private readonly db: TenantDbOrTx) {}
  async create(data: Parameters<LeadsRepository["create"]>[0], actorId: string) {
    return toLead(await this.db.lead.create({ data: { ...data, followUpDate: data.followUpDate ? dateToDb(data.followUpDate) : null, createdBy: actorId } }));
  }
  async list(status?: string) {
    return (await this.db.lead.findMany({ where: status ? { status } : {}, orderBy: [{ followUpDate: "asc" }, { createdAt: "desc" }], take: 200 })).map(toLead);
  }
  async find(id: string) {
    const r = await this.db.lead.findUnique({ where: { id } });
    return r ? toLead(r) : null;
  }
  async update(id: string, expectedVersion: number, patch: { status?: string; notes?: string | null; followUpDate?: string | null; patientId?: string | null }) {
    const { followUpDate, ...rest } = patch;
    const res = await this.db.lead.updateMany({ where: { id, version: expectedVersion }, data: { ...rest, ...(followUpDate !== undefined ? { followUpDate: followUpDate ? dateToDb(followUpDate) : null } : {}), version: { increment: 1 } } });
    if (res.count === 0) throw new StaleVersionError();
    return toLead(await this.db.lead.findUniqueOrThrow({ where: { id } }));
  }
  packages(activeOnly = false) {
    return this.db.treatmentPackage.findMany({ where: activeOnly ? { active: true } : {}, orderBy: { name: "asc" }, select: { id: true, name: true, description: true, pricePaise: true, services: true, active: true } });
  }
  createPackage(data: { name: string; description: string | null; pricePaise: number; services: string[] }, actorId: string) {
    return this.db.treatmentPackage.create({ data: { ...data, createdBy: actorId }, select: { id: true } });
  }
  async visitedWithMarketingConsent(date: string) {
    const rows = await this.db.$queryRaw<{ patientId: string; phone: string }[]>`
      SELECT DISTINCT p.id::text AS "patientId", p.phone
      FROM "Encounter" e JOIN "Patient" p ON p.id = e."patientId"
      WHERE e."businessDate" = ${dateToDb(date)}::date AND p.phone IS NOT NULL
        AND (SELECT c.granted FROM "Consent" c WHERE c.phone = p.phone AND c.kind = 'MARKETING' ORDER BY c."createdAt" DESC LIMIT 1) = true
        AND NOT EXISTS (SELECT 1 FROM "MessageOptOut" o WHERE o.phone = p.phone)`;
    return rows;
  }
}
