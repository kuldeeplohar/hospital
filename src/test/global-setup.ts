/**
 * Integration tests run against a real PostgreSQL. On machines with Docker,
 * set TEST_DATABASE_ADMIN_URL to a Docker Postgres. Otherwise an embedded
 * PostgreSQL server is started in .data/test-pg on a free port.
 */
import { mkdirSync, rmSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import type { TestProject } from "vitest/node";

let stop: (() => Promise<void>) | undefined;

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, () => {
      const addr = srv.address();
      srv.close(() => (typeof addr === "object" && addr ? resolve(addr.port) : reject(new Error("no port"))));
    });
  });
}

export default async function setup(project: TestProject) {
  let adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
  if (!adminUrl) {
    const { default: EmbeddedPostgres } = await import("embedded-postgres");
    const port = await freePort();
    const dir = path.resolve(".data", `test-pg-${port}`);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(path.dirname(dir), { recursive: true });
    const pg = new EmbeddedPostgres({
      databaseDir: dir, port, user: "postgres", password: "postgres", persistent: false,
      initdbFlags: ["--encoding=UTF8", "--locale=C"], onLog: () => undefined, onError: () => undefined,
    });
    await pg.initialise();
    await pg.start();
    adminUrl = `postgresql://postgres:postgres@localhost:${port}/postgres`;
    stop = async () => {
      await pg.stop();
      // Windows may hold the folder briefly after the server exits.
      for (let i = 0; i < 10; i++) {
        try {
          rmSync(dir, { recursive: true, force: true });
          return;
        } catch {
          await new Promise((r) => setTimeout(r, 300));
        }
      }
    };
  }
  project.provide("adminUrl", adminUrl);
  return async () => {
    await stop?.();
  };
}

declare module "vitest" {
  export interface ProvidedContext {
    adminUrl: string;
  }
}
