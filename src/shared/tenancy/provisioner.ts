import "server-only";
import { clientDbName, type TenantProvisionerPort } from "@/modules/platform/services/client.service";
import { decrypt, encrypt, keyRing } from "@/shared/crypto";
import {
  TENANT_MIGRATIONS_DIR, createDatabaseIfMissing, loadMigrations, migrateDatabase, withDatabase,
} from "@/shared/db/migrator";
import { env, rootHost } from "@/shared/env";
import { tenantPools } from "@/shared/db/tenant";
import { createTenantContainer } from "@/shared/container";

/** Creates a client database, migrates it and seeds the defaults. */
export function createProvisioner(): TenantProvisionerPort {
  return {
    async provision(slug) {
      const dbName = clientDbName(slug);
      const adminUrl = env().TENANT_DATABASE_ADMIN_URL;
      await createDatabaseIfMissing(adminUrl, dbName);
      const dbUrl = withDatabase(adminUrl, dbName);
      const migrations = await loadMigrations(TENANT_MIGRATIONS_DIR);
      await migrateDatabase(dbUrl, migrations);
      return { dbName, dbUrlEncrypted: encrypt(dbUrl, keyRing()), schemaVersion: migrations.at(-1)?.name };
    },
    async seed(dbUrlEncrypted, input) {
      const url = decrypt(dbUrlEncrypted, keyRing());
      const db = tenantPools().get(`seed:${url}`, url);
      await createTenantContainer(db).setup.seedDefaults(input);
    },
    rootHostname() {
      return rootHost().split(":")[0]!;
    },
  };
}
