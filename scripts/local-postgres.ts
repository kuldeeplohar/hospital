/**
 * Runs a real PostgreSQL server locally without Docker (for Windows machines
 * without Docker Desktop). Data lives in .data/pg. Stop with Ctrl+C.
 *
 *   npm run db:local            -> port 5433, user postgres / password postgres
 */
import EmbeddedPostgres from "embedded-postgres";

const port = Number(process.env.LOCAL_PG_PORT ?? 5433);
const pg = new EmbeddedPostgres({
  databaseDir: process.env.LOCAL_PG_DIR ?? ".data/pg",
  user: "postgres",
  password: "postgres",
  port,
  persistent: true,
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  onLog: () => undefined,
  onError: (e) => console.error(String(e)),
});

async function main() {
  const fs = await import("node:fs");
  if (!fs.existsSync(`${process.env.LOCAL_PG_DIR ?? ".data/pg"}/PG_VERSION`)) await pg.initialise();
  await pg.start();
  console.log(`PostgreSQL running on postgresql://postgres:postgres@localhost:${port}/postgres`);
  const stop = async () => {
    await pg.stop();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
