/**
 * Unit of work: multi-table writes run in one database transaction. Services
 * receive repositories bound to the transaction; they never see Prisma.
 */
export interface TxOptions {
  /** Use SERIALIZABLE for read-check-write rules; the UoW retries conflicts. */
  isolation?: "ReadCommitted" | "RepeatableRead" | "Serializable";
  retries?: number;
  timeoutMs?: number;
}

export interface UnitOfWork<R> {
  run<T>(work: (repos: R) => Promise<T>, options?: TxOptions): Promise<T>;
}

/** For composing services inside an existing transaction: runs work with the same repositories. */
export class PassThroughUnitOfWork<R> implements UnitOfWork<R> {
  constructor(private readonly repos: R) {}
  run<T>(work: (repos: R) => Promise<T>): Promise<T> {
    return work(this.repos);
  }
}
