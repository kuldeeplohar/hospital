import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import { PrismaClient } from "@/generated/tenant/client";

export type TenantDb = PrismaClient;
export type TenantTx = Omit<PrismaClient, "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends">;
export type TenantDbOrTx = TenantDb | TenantTx;

/**
 * Small, capped cache of tenant database pools with idle eviction.
 *
 * Connection budget per process = TENANT_POOL_MAX x TENANT_POOL_CONNECTIONS.
 * With the defaults (50 x 5 = 250) put PgBouncer (transaction mode) or the
 * managed provider's pooler in front of PostgreSQL in production; see
 * docs/operations.md. Pools idle for TENANT_POOL_IDLE_MS are closed; when the
 * cache is full the least recently used pool is closed first.
 */
interface Entry {
  db: TenantDb;
  pool: pg.Pool;
  lastUsed: number;
}

export interface TenantPoolOptions {
  maxPools: number;
  connectionsPerPool: number;
  idleMs: number;
}

export class TenantPoolCache {
  private readonly entries = new Map<string, Entry>();
  private sweeper: NodeJS.Timeout | undefined;

  constructor(private readonly opts: TenantPoolOptions) {}

  get size(): number {
    return this.entries.size;
  }

  get(key: string, connectionString: string): TenantDb {
    const existing = this.entries.get(key);
    if (existing) {
      existing.lastUsed = Date.now();
      // refresh LRU order
      this.entries.delete(key);
      this.entries.set(key, existing);
      return existing.db;
    }
    while (this.entries.size >= this.opts.maxPools) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      void this.evict(oldestKey);
    }
    const pool = new pg.Pool({
      connectionString,
      max: this.opts.connectionsPerPool,
      idleTimeoutMillis: Math.min(this.opts.idleMs, 60_000),
      // UTC sessions: database now() and Prisma-written timestamps agree.
      options: "-c TimeZone=UTC",
    });
    pool.on("error", () => undefined);
    const db = new PrismaClient({ adapter: new PrismaPg(pool) });
    this.entries.set(key, { db, pool, lastUsed: Date.now() });
    this.startSweeper();
    return db;
  }

  async evict(key: string): Promise<void> {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.entries.delete(key);
    await entry.db.$disconnect().catch(() => undefined);
    await entry.pool.end().catch(() => undefined);
  }

  async sweep(now = Date.now()): Promise<number> {
    let evicted = 0;
    for (const [key, entry] of this.entries) {
      if (now - entry.lastUsed > this.opts.idleMs) {
        await this.evict(key);
        evicted++;
      }
    }
    return evicted;
  }

  async closeAll(): Promise<void> {
    if (this.sweeper) clearInterval(this.sweeper);
    this.sweeper = undefined;
    await Promise.all([...this.entries.keys()].map((k) => this.evict(k)));
  }

  private startSweeper() {
    if (this.sweeper) return;
    this.sweeper = setInterval(() => void this.sweep(), Math.max(10_000, Math.floor(this.opts.idleMs / 2)));
    this.sweeper.unref();
  }
}

const globalForTenant = globalThis as unknown as { __tenantPools?: TenantPoolCache };

export function tenantPools(): TenantPoolCache {
  globalForTenant.__tenantPools ??= new TenantPoolCache({
    maxPools: Number(process.env.TENANT_POOL_MAX ?? 50),
    connectionsPerPool: Number(process.env.TENANT_POOL_CONNECTIONS ?? 5),
    idleMs: Number(process.env.TENANT_POOL_IDLE_MS ?? 300_000),
  });
  return globalForTenant.__tenantPools;
}
