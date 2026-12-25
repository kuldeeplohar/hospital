/**
 * Simple HTTP load test against a running server (use a production build):
 *   npm run build && npx next start -p 3100
 *   npx tsx scripts/load-test.ts --base http://demo-small.localhost:3100 --seconds 20 --concurrency 20
 * Reports requests/second, latency percentiles and errors per path. It only
 * reads public pages and the health check; it never signs in or writes data.
 * Concurrency limits for writes (one slot, one bed, one batch, one payment)
 * are proved by the integration tests on real PostgreSQL.
 */
import { arg } from "./_cli";

const base = (arg("base") ?? "http://demo-small.localhost:3000").replace(/\/$/, "");
const seconds = Number(arg("seconds") ?? 15);
const concurrency = Number(arg("concurrency") ?? 10);
const paths = (arg("paths") ?? "/api/health,/site,/site/book,/app/login").split(",");

type Stat = { ok: number; fail: number; times: number[] };
const stats = new Map<string, Stat>(paths.map((p) => [p, { ok: 0, fail: 0, times: [] }]));
const pct = (xs: number[], p: number) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]!;
};

async function worker(id: number, until: number) {
  let i = id;
  while (Date.now() < until) {
    const path = paths[i++ % paths.length]!;
    const st = stats.get(path)!;
    const t0 = performance.now();
    try {
      const res = await fetch(base + path, { redirect: "manual", headers: { "user-agent": "setu-load-test" } });
      await res.arrayBuffer();
      if (res.status < 400) st.ok++;
      else st.fail++;
    } catch {
      st.fail++;
    }
    st.times.push(performance.now() - t0);
  }
}

async function main() {
  // Warm up each path once so compile/cold-start time is not measured.
  for (const p of paths) await fetch(base + p, { redirect: "manual" }).then((r) => r.arrayBuffer()).catch(() => undefined);
  const start = Date.now();
  const until = start + seconds * 1000;
  await Promise.all(Array.from({ length: concurrency }, (_, i) => worker(i, until)));
  const elapsed = (Date.now() - start) / 1000;
  let total = 0;
  const rows = [...stats].map(([path, s]) => {
    total += s.ok + s.fail;
    return { path, requests: s.ok + s.fail, errors: s.fail, p50: Math.round(pct(s.times, 50)), p95: Math.round(pct(s.times, 95)), p99: Math.round(pct(s.times, 99)) };
  });
  console.table(rows);
  console.log(`base=${base} concurrency=${concurrency} seconds=${seconds} total=${total} rps=${(total / elapsed).toFixed(1)}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
