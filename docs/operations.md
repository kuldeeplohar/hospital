# Operations guide

## What runs

| Process | Command | Notes |
|---|---|---|
| Web | `node server.js` (Docker `web` target) or `npm start` | Next.js standalone server, port 3000 |
| Worker | `npm run worker` (Docker `worker` target) | pg-boss jobs + 10-second WhatsApp outbox loop. Run 1–2 copies; jobs are claimed safely |
| Migrations | `npm run control:migrate && npm run tenant:migrate` | run before starting a new release (Docker `migrate` service) |

Health checks: `GET /api/health` (liveness), `GET /api/health?ready=1` (database reachable; also reports failed jobs in the last hour).

## Production target (Indian region)

- Server: any Linux VM or container service in **ap-south-1 (Mumbai) / ap-south-2 (Hyderabad)** or an Indian data centre.
- Database: managed PostgreSQL 16+ in the same region, with `btree_gist` and `pg_trgm` extensions allowed, automatic daily backups and point-in-time recovery switched on.
- Files: stored in each client's own database (table `StoredFile`), so no S3 bucket is needed and the database backup covers files. Plan disk for them: uploads are up to 10 MB each (radiology up to the server-action body limit).
- TLS: terminate HTTPS at the load balancer; wildcard certificate for `*.your-domain` plus each custom clinic domain. Set `TRUST_PROXY=true` only behind that proxy.
- DNS: `your-domain` (marketing), `admin.your-domain` (super admin), `*.your-domain` (clinics).

## Connections and pooling

Each web/worker process keeps one control pool (10 connections) and at most `TENANT_POOL_MAX` client pools of `TENANT_POOL_CONNECTIONS` each, closing pools idle for `TENANT_POOL_IDLE_MS`.

Worst case per process = `10 + TENANT_POOL_MAX × TENANT_POOL_CONNECTIONS` (default 10 + 50 × 5 = 260). With 2 web + 1 worker that is 780 — more than most managed databases allow. Therefore in production:

1. Put **PgBouncer** (or the provider's pooler, e.g. RDS Proxy) in **transaction mode** in front of PostgreSQL and point `CONTROL_DATABASE_URL` and the client URLs at it.
2. Keep `TENANT_POOL_CONNECTIONS=3–5` and size `TENANT_POOL_MAX` to the number of clinics active at the same time.
3. pg-boss uses the control database; in transaction pooling mode keep the worker's `useListenNotify` off (default).
4. `TENANT_DATABASE_ADMIN_URL` must connect **directly** (not through PgBouncer) because it runs `CREATE DATABASE`.

All sessions run in UTC (`-c TimeZone=UTC`); the app shows Asia/Kolkata.

## Releases and rollback

Migrations are always **backward compatible**: add columns/tables first, move data in a later release, remove old columns only in a release after that. So the previous app version keeps working on the new schema.

Release:
1. `npm run tenant:backup-check` (all clients reachable, at the latest migration).
2. Build images; run `migrate` (control, then every client; resumable — re-run after fixing a failure; the report lists failed clients).
3. Start new web + worker; watch `/api/health?ready=1` and logs.

Rollback: redeploy the previous image tag. No schema rollback is needed because migrations are additive. If a migration itself is wrong, write a new forward migration — never edit an applied one (the runner refuses changed checksums).

## Backups and restore drill

- Managed database snapshots + point-in-time recovery are the primary backup.
- Per-client logical export: `npm run tenant:export -- --client <slug>` (ZIP of JSON lines per table + manifest). Clinics can also download it themselves at **Settings → Export all data**, even in read-only mode.
- **Restore drill** (do it monthly): `npm run tenant:restore -- --from <zip> --db setu_restore_<slug>_<date>`. It always restores into a **new** database, migrates it, loads every table with guards paused, then checks every row count against the manifest. After checking, `--attach-client <slug>` switches the client to the restored database. The integration test `restore.int.test.ts` runs this drill automatically.
- `npm run tenant:backup-check` after any restore.

## Monitoring

- Logs are JSON (pino) with names, phone numbers, message bodies, tokens and clinical text redacted. Ship stdout to your log service and alert on `level >= 50`.
- `/api/health?ready=1` every minute from an uptime monitor.
- Alert when `failedJobsLastHour` > 0 or when WhatsApp shows failed messages (staff also see them on the WhatsApp screen).
- `SENTRY_DSN` is accepted by the configuration, but the Sentry SDK is **not wired yet**; server errors go to the JSON log through `instrumentation.ts`.

## Sales demo

`npm run demo:reset -- --client demo-small` (also `demo-large`, `demo-hospital`) drops that demo database and re-seeds invented data. Only clients whose short name starts with `demo-` can be reset. Schedule it nightly on the demo server.

## Handover / self-hosting

- `SINGLE_TENANT=true` serves one client regardless of hostname.
- `npm run handover` writes `handover/clinic-setu-<date>/` from Git's file list, excluding `.env*`, `.data`, local storage and Git history, and refuses if it finds anything that looks like a secret.

## Hospital jobs and settings (Phases 9–12)

| Job | When (IST) | What |
|---|---|---|
| `ipd.daily-charges` | 00:10 daily | Posts completed bed days for every admitted patient (midnight census). Safe to run again. |
| `store.equipment-service-due` | 06:30 daily | Marks equipment "service due soon" (7 days before) or "overdue". Safe to run again. |

- `VIDEO_PROVIDER` / `VIDEO_JITSI_BASE_URL`: see README. Empty means video is off.
- Patient app sign-in codes travel through the WhatsApp outbox: keep `npm run worker` running.
- The patient app service worker is served from `/app-sw.js` with `Service-Worker-Allowed: /app/`; keep that header if a reverse proxy rewrites headers.
