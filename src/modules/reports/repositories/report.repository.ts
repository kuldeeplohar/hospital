export interface DaySummary {
  encounters: number;
  waiting: number;
  appointments: Record<string, number>;
  collectionPaise: number;
  refundsPaise: number;
  byMode: Record<string, number>;
  duesPaise: number;
  newPatients: number;
}

export interface ReportRepository {
  daySummary(date: string): Promise<DaySummary>;
  collectionByDay(from: string, to: string): Promise<{ day: string; paymentsPaise: number; refundsPaise: number }[]>;
  collectionByMode(from: string, to: string): Promise<{ mode: string; amountPaise: number }[]>;
  doctorWise(from: string, to: string): Promise<{ doctorId: string; doctorName: string; visits: number; billedPaise: number }[]>;
  noShows(from: string, to: string): Promise<{ day: string; count: number }[]>;
  newVsReturning(from: string, to: string): Promise<{ newPatients: number; returningPatients: number }>;
}
