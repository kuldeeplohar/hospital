import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import { PrismaClient } from "@/generated/control/client";

export type ControlDb = PrismaClient;

const globalForControl = globalThis as unknown as { __controlDb?: ControlDb; __controlPool?: pg.Pool };

export function createControlDb(connectionString: string, max = 10): { db: ControlDb; pool: pg.Pool } {
  // Every session runs in UTC so database now() matches the UTC values Prisma writes.
  const pool = new pg.Pool({ connectionString, max, idleTimeoutMillis: 30_000, options: "-c TimeZone=UTC" });
  pool.on("error", () => undefined); // idle client errors are handled by pg reconnecting
  const db = new PrismaClient({ adapter: new PrismaPg(pool) });
  return { db, pool };
}

/** Process-wide control database client. */
export function controlDb(): ControlDb {
  if (!globalForControl.__controlDb) {
    const url = process.env.CONTROL_DATABASE_URL;
    if (!url) throw new Error("CONTROL_DATABASE_URL is not set");
    const { db, pool } = createControlDb(url);
    globalForControl.__controlDb = db;
    globalForControl.__controlPool = pool;
  }
  return globalForControl.__controlDb;
}

export function controlPool(): pg.Pool {
  controlDb();
  return globalForControl.__controlPool!;
}
