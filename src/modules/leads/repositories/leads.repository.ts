export interface LeadRow { id: string; name: string; phone: string | null; source: string; interest: string | null; status: string; notes: string | null; followUpDate: string | null; patientId: string | null; version: number; createdAt: Date }

export interface LeadsRepository {
  create(data: { branchId: string; name: string; phone: string | null; source: string; interest: string | null; notes: string | null; followUpDate: string | null }, actorId: string): Promise<LeadRow>;
  list(status?: string): Promise<LeadRow[]>;
  find(id: string): Promise<LeadRow | null>;
  update(id: string, expectedVersion: number, patch: { status?: string; notes?: string | null; followUpDate?: string | null; patientId?: string | null }): Promise<LeadRow>;
  packages(activeOnly?: boolean): Promise<{ id: string; name: string; description: string | null; pricePaise: number; services: string[]; active: boolean }[]>;
  createPackage(data: { name: string; description: string | null; pricePaise: number; services: string[] }, actorId: string): Promise<{ id: string }>;
  /** Patients seen on a day who have marketing consent, with phone. */
  visitedWithMarketingConsent(date: string): Promise<{ patientId: string; phone: string }[]>;
}
