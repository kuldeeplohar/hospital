import { randomUUID } from "node:crypto";
import { createTenantContainer, type TenantContainer } from "@/shared/container";
import { createControlDb } from "@/shared/db/control";
import {
  CONTROL_MIGRATIONS_DIR, TENANT_MIGRATIONS_DIR, createDatabaseIfMissing, dropDatabaseIfExists, loadMigrations, migrateDatabase, withDatabase,
} from "@/shared/db/migrator";
import { TenantPoolCache, type TenantDb } from "@/shared/db/tenant";
import { systemActor, type Actor } from "@/modules/core/domain/types";
import { ALL_PERMISSIONS } from "@/modules/registry";

export const pools = new TenantPoolCache({ maxPools: 20, connectionsPerPool: 30, idleMs: 600_000 });

function adminUrl(): string {
  const url = process.env.TENANT_DATABASE_ADMIN_URL;
  if (!url) throw new Error("TENANT_DATABASE_ADMIN_URL missing in test env");
  return url;
}

export interface TestTenant {
  name: string;
  url: string;
  db: TenantDb;
  c: TenantContainer;
  branchId: string;
  actor: Actor;
  drop(): Promise<void>;
}

/** Creates a fresh, migrated and seeded client database. */
export async function createTestTenant(prefix = "t"): Promise<TestTenant> {
  const name = `test_${prefix}_${randomUUID().replace(/-/g, "").slice(0, 10)}`;
  await createDatabaseIfMissing(adminUrl(), name);
  const url = withDatabase(adminUrl(), name);
  await migrateDatabase(url, await loadMigrations(TENANT_MIGRATIONS_DIR));
  const db = pools.get(name, url);
  const c = createTenantContainer(db);
  const { branchId } = await c.setup.seedDefaults({ clinicName: "Test Clinic" });
  const actor: Actor = { ...systemActor("test", branchId), id: randomUUID(), name: "Test Staff", permissions: new Set(ALL_PERMISSIONS) };
  return {
    name, url, db, c, branchId, actor,
    async drop() {
      await pools.evict(name);
      await dropDatabaseIfExists(adminUrl(), name);
    },
  };
}

export async function createTestControl() {
  const name = `test_control_${randomUUID().replace(/-/g, "").slice(0, 10)}`;
  await createDatabaseIfMissing(adminUrl(), name);
  const url = withDatabase(adminUrl(), name);
  await migrateDatabase(url, await loadMigrations(CONTROL_MIGRATIONS_DIR));
  const { db, pool } = createControlDb(url, 5);
  return {
    url, db,
    async drop() {
      await db.$disconnect();
      await pool.end();
      await dropDatabaseIfExists(adminUrl(), name);
    },
  };
}

export function actorWith(base: Actor, permissions: string[], overrides: Partial<Actor> = {}): Actor {
  return { ...base, permissions: new Set(permissions), ...overrides };
}
