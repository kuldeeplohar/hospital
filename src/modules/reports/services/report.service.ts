import { diffDays, istDate, type IsoDate } from "@/shared/dates";
import { ValidationError } from "@/shared/errors";
import type { ReportRepository } from "../repositories/report.repository";

export class ReportService {
  constructor(private readonly repo: ReportRepository) {}

  today(date: IsoDate = istDate()) {
    return this.repo.daySummary(date);
  }

  /** Range reports; at most one year per request. */
  async range(from: IsoDate, to: IsoDate) {
    if (to < from) throw new ValidationError({ to: ["v.schedule.endBeforeStart"] });
    if (diffDays(from, to) > 366) throw new ValidationError({ to: ["v.report.rangeTooLong"] });
    const [byDay, byMode, doctors, noShows, patients] = await Promise.all([
      this.repo.collectionByDay(from, to),
      this.repo.collectionByMode(from, to),
      this.repo.doctorWise(from, to),
      this.repo.noShows(from, to),
      this.repo.newVsReturning(from, to),
    ]);
    return { byDay, byMode, doctors, noShows, patients };
  }
}
