import { controlPool } from "./control";

/**
 * Fixed-window rate limit stored in the control database (works across
 * several web servers, no Redis). Returns true if the request is allowed.
 */
export async function rateLimit(key: string, max: number, windowSeconds: number): Promise<boolean> {
  const now = Date.now();
  const windowStart = now - (now % (windowSeconds * 1000));
  const id = `app:${key}:${windowStart}`;
  const { rows } = await controlPool().query<{ count: number }>(
    `INSERT INTO "rateLimit" (id, key, count, "lastRequest") VALUES ($1, $1, 1, $2)
     ON CONFLICT (key) DO UPDATE SET count = "rateLimit".count + 1, "lastRequest" = $2
     RETURNING count`,
    [id, now],
  );
  if (Math.random() < 0.01) {
    void controlPool().query(`DELETE FROM "rateLimit" WHERE key LIKE 'app:%' AND "lastRequest" < $1`, [now - 3_600_000]).catch(() => undefined);
  }
  return (rows[0]?.count ?? 0) <= max;
}
