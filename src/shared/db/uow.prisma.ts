import { isRetryableTxError } from "@/shared/errors";
import type { TxOptions, UnitOfWork } from "@/shared/uow";
import type { TenantDb, TenantTx } from "./tenant";

export class PrismaUnitOfWork<R> implements UnitOfWork<R> {
  constructor(
    private readonly db: TenantDb,
    private readonly makeRepos: (tx: TenantTx) => R,
  ) {}

  async run<T>(work: (repos: R) => Promise<T>, options: TxOptions = {}): Promise<T> {
    const retries = options.retries ?? (options.isolation === "Serializable" ? 5 : 0);
    let attempt = 0;
    for (;;) {
      try {
        return await this.db.$transaction((tx) => work(this.makeRepos(tx)), {
          isolationLevel: options.isolation ?? "ReadCommitted",
          timeout: options.timeoutMs ?? 15_000,
          maxWait: 10_000,
        });
      } catch (err) {
        if (attempt < retries && isRetryableTxError(err)) {
          attempt++;
          await new Promise((r) => setTimeout(r, 10 * attempt + Math.floor(Math.random() * 20)));
          continue;
        }
        throw err;
      }
    }
  }
}
