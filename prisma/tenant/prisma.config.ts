import { defineConfig } from "prisma/config";

// Used for "prisma generate" and "prisma migrate diff". Migrations are applied
// by our own runner (scripts/*-migrate.ts) so every client database is handled
// the same way and runs are resumable.
export default defineConfig({
  schema: "schema.prisma",
  migrations: { path: "migrations" },
  datasource: { url: process.env.PRISMA_DIFF_URL ?? "postgresql://localhost/unused" },
});
