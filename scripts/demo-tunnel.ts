/**
 * One-command demo over a free Cloudflare quick tunnel: no domain, no S3, no
 * Cloudflare account. Everything runs on this laptop; Cloudflare only gives a
 * public https link to it.
 *
 *   npm run demo                  -> Ganga Care Hospital (demo-hospital)
 *   npm run demo -- demo-small    -> another client, by slug
 *
 * Starts local PostgreSQL (unless it already runs), the tunnel, the web app
 * and the worker. Writes .env.local with the tunnel address; Ctrl+C stops
 * everything it started and removes that .env.local, so *.localhost works again.
 *
 * Needs cloudflared once:  winget install --id Cloudflare.cloudflared -e
 */
import "./_env";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import pg from "pg";

const slug = process.argv[2] ?? "demo-hospital";
const ENV_LOCAL = ".env.local";
const BACKUP = ".env.local.before-demo";
const MARK = "# Written by `npm run demo`. Removed again when the demo stops.";
const isWin = process.platform === "win32";
const children: { name: string; proc: ChildProcess }[] = [];
let stopping = false;

function say(message: string) {
  console.log(`[demo] ${message}`);
}

function portOpen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });
}

function start(name: string, command: string, args: string[], onLine?: (line: string) => void): ChildProcess {
  // npm is a .cmd file on Windows and needs a shell; cloudflared is a plain .exe.
  const proc = spawn(command, args, { shell: isWin && command === "npm", stdio: ["ignore", "pipe", "pipe"] });
  const relay = (chunk: Buffer) => {
    for (const line of chunk.toString().split(/\r?\n/)) {
      if (!line.trim()) continue;
      onLine?.(line);
      if (name !== "tunnel") console.log(`[${name}] ${line}`);
    }
  };
  proc.stdout?.on("data", relay);
  proc.stderr?.on("data", relay);
  proc.on("exit", (code) => {
    if (!stopping) {
      say(`${name} stopped unexpectedly (exit ${code ?? "?"}). Stopping the demo.`);
      void stop(1);
    }
  });
  children.push({ name, proc });
  return proc;
}

async function waitFor(what: string, check: () => Promise<boolean>, timeoutMs: number) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`${what} did not become ready in ${Math.round(timeoutMs / 1000)} s`);
}

async function databaseReady(): Promise<boolean> {
  const client = new pg.Client({ connectionString: process.env.CONTROL_DATABASE_URL, connectionTimeoutMillis: 3000 });
  try {
    await client.connect();
    await client.query("select 1");
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => undefined);
  }
}

function tunnelUrl(proc: ChildProcess): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Cloudflare did not give a link in 60 s. Check the internet and try again.")), 60_000);
    const look = (chunk: Buffer) => {
      const match = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(chunk.toString());
      if (match) {
        clearTimeout(timer);
        resolve(match[0]);
      }
    };
    proc.stdout?.on("data", look);
    proc.stderr?.on("data", look);
  });
}

function writeEnvLocal(url: string) {
  if (existsSync(ENV_LOCAL) && !readFileSync(ENV_LOCAL, "utf8").startsWith(MARK)) {
    renameSync(ENV_LOCAL, BACKUP);
    say(`Your own ${ENV_LOCAL} was moved to ${BACKUP}; it is put back when the demo stops.`);
  }
  const host = new URL(url).host;
  writeFileSync(
    ENV_LOCAL,
    [MARK, `APP_URL=${url}`, "SINGLE_TENANT=true", `SINGLE_TENANT_SLUG=${slug}`, `DEV_ALLOWED_ORIGINS=${host}`, ""].join("\n"),
  );
}

function restoreEnvLocal() {
  if (existsSync(ENV_LOCAL) && readFileSync(ENV_LOCAL, "utf8").startsWith(MARK)) rmSync(ENV_LOCAL);
  if (existsSync(BACKUP) && !existsSync(ENV_LOCAL)) renameSync(BACKUP, ENV_LOCAL);
}

async function stop(code: number) {
  if (stopping) return;
  stopping = true;
  say("Stopping...");
  // Ctrl+C reaches the children too; give them a moment to shut down cleanly (PostgreSQL above all).
  const exited = (p: ChildProcess) => p.exitCode !== null || p.signalCode !== null;
  for (let i = 0; i < 10 && children.some((c) => !exited(c.proc)); i++) await new Promise((r) => setTimeout(r, 500));
  for (const { proc } of [...children].reverse()) {
    if (exited(proc) || !proc.pid) continue;
    if (isWin) spawnSync("taskkill", ["/pid", String(proc.pid), "/T", "/F"], { stdio: "ignore" });
    else proc.kill("SIGINT");
  }
  restoreEnvLocal();
  say("Demo stopped. The public link no longer works.");
  process.exit(code);
}

async function main() {
  if (!/^[a-z0-9-]+$/.test(slug)) throw new Error(`"${slug}" is not a client slug (example: demo-hospital).`);
  if (spawnSync("cloudflared", ["--version"], { stdio: "ignore" }).status !== 0) {
    throw new Error("cloudflared is not installed. Run once:  winget install --id Cloudflare.cloudflared -e  then open a new terminal.");
  }
  if (await portOpen(3000)) throw new Error("Port 3000 is already in use. Stop the other `npm run dev` first.");

  process.on("SIGINT", () => void stop(0));
  process.on("SIGTERM", () => void stop(0));

  if (await portOpen(5433)) {
    say("PostgreSQL is already running on 5433; using it.");
  } else {
    say("Starting PostgreSQL...");
    start("db", "npm", ["run", "db:local"]);
  }
  await waitFor("PostgreSQL", databaseReady, 90_000);

  say("Opening the Cloudflare tunnel...");
  const url = await tunnelUrl(start("tunnel", "cloudflared", ["tunnel", "--no-autoupdate", "--url", "http://localhost:3000"]));
  writeEnvLocal(url);

  say("Starting the web app and the worker...");
  start("web", "npm", ["run", "dev"]);
  start("worker", "npm", ["run", "worker"]);
  await waitFor("Web app", async () => (await fetch("http://localhost:3000/api/health").catch(() => null))?.ok === true, 180_000);

  say("Preparing the first pages (first open is slow otherwise)...");
  for (const path of ["/login", "/site", "/site/book", "/dashboard"]) await fetch(`http://localhost:3000${path}`, { redirect: "manual" }).catch(() => null);

  const password = process.env.DEMO_PASSWORD ?? "Setu-Demo-2026!";
  console.log(
    [
      "",
      "==================================================================",
      `  DEMO LINK:  ${url}/login`,
      `  Website:    ${url}/site     Booking: ${url}/site/book`,
      `  Clinic:     ${slug}`,
      `  Logins:     reception@${slug}.test, doctor@${slug}.test (any staff role, same pattern)`,
      `  Password:   ${password}   (demo only)`,
      "  Keep this window open. Press Ctrl+C to stop the demo.",
      "==================================================================",
      "",
    ].join("\n"),
  );
}

main().catch((e: unknown) => {
  say(e instanceof Error ? e.message : String(e));
  void stop(1);
});
