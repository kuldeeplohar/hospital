# Clinic Setu

One management system for small clinics, large clinics and hospitals — one codebase. The client type only decides which modules start switched on; the super admin can switch any module on or off per client.

Name, logo and colours live in `src/shared/config/brand.ts`, `public/brand/logo.svg` and `src/app/globals.css`.

## Versions (recorded when installed)

| Package | Version | Note |
|---|---|---|
| Node.js | 22.12+ (developed on 26.14) | pg-boss 12 needs ≥ 22.12 |
| Next.js | 16.5.3 | App Router; `src/proxy.ts` (Next 16 renamed middleware to proxy) |
| React | 19.3.1 | |
| TypeScript | 6.0.3 | `strict` + `noUncheckedIndexedAccess`. TS 7.1 is "latest" on npm, but `typescript-eslint` and `eslint-config-next` support `<6.1` only |
| Prisma ORM | 7.10.1 | Prisma 8.0.1 exists, but Better Auth's Prisma adapter supports Prisma ≤ 7, so 7.10.1 is the newest compatible version |
| PostgreSQL | 17 (Docker) / 19 beta (embedded, local tests only) | |
| Better Auth | 1.7.32 | email + password, two-step (TOTP) plugin, database rate limit |
| pg-boss | 12.43.0 | jobs on the control database, no Redis |
| Zod | 4.6.7 | |
| Tailwind CSS | 4.3.5 | |
| TanStack Query / Table | 5.108.9 / 8.21.3 | Table v9 is new with a different API; v8 kept |
| Vitest | 5.1.2 | |
| Playwright | 1.66.1 | |
| ESLint | 9.39.5 | ESLint 10 exists; `eslint-config-next` plugins are verified on 9 |

The lockfile (`package-lock.json`) is committed. npm 11 blocks install scripts by default; the approved ones are listed under `allowScripts` in `package.json`.

## Where this differs from the build prompt

- **Prisma 7, not 8** — see table. Prisma 7 needs a driver adapter (`@prisma/adapter-pg`) and has no datasource URL in the schema.
- **Migrations are applied by our own runner** (`src/shared/db/migrator.ts`), not `prisma migrate deploy`, so the control database and every client database use the same resumable, checksummed process. Prisma still generates SQL (`npm run db:diff`).
- **No Docker on this development machine**: integration tests start a real PostgreSQL through `embedded-postgres`. With Docker, set `TEST_DATABASE_ADMIN_URL` to use the Docker database instead.
- **Next 16 proxy**: request id, CSP nonce and admin-host separation live in `src/proxy.ts`.

## Quick start (Windows, no Docker)

```powershell
npm install
copy .env.example .env      # then fill AUTH_SECRET and ENCRYPTION_KEYS (commands are in the file)
npm run db:local             # keep this terminal open: PostgreSQL on port 5433
npm run setup:dev            # control DB migrations + demo clients
npm run dev                  # http://localhost:3000
```

Uploaded files (patient documents, photos, radiology images) are stored in each client's own database (table `StoredFile`). There is no S3 or other outside storage, so a client's database backup holds its files too.

With Docker Desktop: `docker compose up -d db`, then the same `npm run setup:dev` and `npm run dev`.

Open:
- `http://admin.localhost:3000` — super admin (`superadmin@clinicsetu.test`)
- `http://demo-small.localhost:3000` — small clinic
- `http://demo-large.localhost:3000` — large clinic
- `http://demo-hospital.localhost:3000` — hospital

Demo accounts per clinic: `owner@`, `admin@`, `doctor@`, `reception@`, `nurse@`, `lab@`, `pharmacy@`, `accounts@` + `<slug>.test`. Demo password: the `DEMO_PASSWORD` environment variable, default `Setu-Demo-2026!` (demo data only, all invented). Owner, admin and super admin must set up two-step verification at first sign-in.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` / `build` / `start` | web app |
| `npm run worker` | long-running job worker (pg-boss) |
| `npm run typecheck` / `lint` | TypeScript and ESLint (Prisma import rule enforced) |
| `npm test` | unit tests |
| `npm run test:integration` | repository/concurrency tests on real PostgreSQL |
| `npm run test:e2e` | Playwright journeys |
| `npm run control:migrate` | create + migrate the control database |
| `npm run tenant:create -- --slug x --name "X" --type SMALL_CLINIC --owner-name "..." --owner-email ...` | new client with its own database (owner password from `OWNER_PASSWORD`) |
| `npm run tenant:migrate [-- --client slug]` | migrate all client databases; resumable; prints a report |
| `npm run tenant:export -- --client slug` | full ZIP export (JSON lines per table) |
| `npm run tenant:backup-check` | reachability, migration level, audit trigger, row counts |
| `npm run db:diff -- --target tenant --name x` | generate the next migration SQL from `schema.prisma` |
| `npm run handover` | clean source copy without secrets, client data, `.env` or Git history |

## Architecture

`Page / Route handler / Server Action → Zod → Service → Repository interface → Prisma repository → PostgreSQL`

- `src/modules/<module>/{domain,schemas,repositories,services,components}`
- Prisma is imported only in `*.prisma.repository.ts`, `src/shared/db` and scripts (ESLint rule).
- `src/shared/container.ts` is the composition root; `PrismaUnitOfWork` runs multi-table writes in one transaction.
- Errors: typed `AppError`s → `{ error: { code, message, fieldErrors?, requestId } }`.
- Control database (`prisma/control`): clients, domains, modules, staff identities, sessions, memberships, encrypted connection strings, support access log. **No patient data.**
- One database per client (`prisma/tenant`): all clinical, billing and staff data.
- The client is found from the hostname on the server and membership is checked on every request (`src/shared/auth/context.ts`).

See `docs/` for operations, security and the per-phase reports.

## Modules by phase

| Phase | What | Main screens |
|---|---|---|
| 1–2 | Foundation, sign-in, roles, clients, super admin | `/login`, `/settings/*`, `admin.<host>` |
| 3–4 | Patients, schedule, appointments, OPD, prescriptions | `/patients`, `/appointments`, `/reception`, `/opd`, `/consult` |
| 5–6 | Billing, cash closing, WhatsApp, website, reports | `/billing`, `/whatsapp`, `/site`, `/reports` |
| 7 | Pharmacy, laboratory, radiology | `/pharmacy`, `/lab`, `/radiology` |
| 8 | Staff/HR, accounts, leads | `/hr`, `/accounts`, `/leads` |
| 9 | IPD, beds, nursing, discharge | `/ipd`, `/ipd/<id>`, `/nursing` |
| 10 | Emergency, ICU chart, MLC, operation theatre | `/emergency`, `/ot` |
| 11 | Insurance/TPA, blood bank, ambulance, diet, equipment | `/insurance`, `/store` |
| 12 | Branches, patient app, video interface, ABDM status | `/settings/branches`, `/app`, `/settings/abdm` |

Hospital workflow assumptions that a doctor, nurse and billing manager must confirm are in `docs/hospital-workflow-questions.md`.

## WhatsApp panel (Synqer API)

Set up per clinic on `/whatsapp` (permission `whatsapp.manage`). Full steps are in `docs/whatsapp-panel.md`.

1. Choose provider **WhatsApp panel**, enter the panel login email and password. It is tested against the panel and saved only if it works (stored encrypted).
2. **Load approved templates** and link each message (appointment confirmation, reminder, bill ready, login code…) to an approved panel template, choosing which value fills `{{1}}`, `{{2}}`…. Send a test to your own number.
3. Run the worker (`npm run worker`). Messages leave from the outbox every minute; the provider's charge is saved per message and the month's total is shown on `/whatsapp`. Low balance, expired plan or a broken login shows a red banner.
4. **Campaigns** (`/whatsapp/campaigns`): one approved template to patients who gave marketing consent and did not send STOP, in batches of 100, optionally scheduled.

The panel sends templates only: WhatsApp booking, bot replies and staff free-text replies stay off with this provider. `WHATSAPP_PANEL_BASE_URL` (default `https://backend-v2.synqer.io`) sets the API origin.

## Patient app

`https://<clinic host>/app` — patients sign in with a 6-digit code sent on WhatsApp to the number registered at the clinic, see family members on that number, upcoming appointments, signed prescriptions, approved lab reports and final bills (with the insurer's share shown apart). It can be installed to the home screen; the service worker keeps only an offline page. Codes need the WhatsApp outbox worker (`npm run worker`) and a configured WhatsApp provider; in development the mock provider shows messages on `/whatsapp/test-phone`.

## Optional settings

| Variable | Meaning |
|---|---|
| `VIDEO_PROVIDER` | empty = video off; `mock` = local test room page; `jitsi` = self-hosted Jitsi Meet at `VIDEO_JITSI_BASE_URL` (https). Video needs the opt-in "extensions" module. |
| `VIDEO_JITSI_BASE_URL` | e.g. `https://meet.your-hospital.in` (use your own server for patient privacy) |

Multi-branch, video and ABDM belong to the opt-in **extensions** module (switch it on per client in super admin). ABDM is shown as **not connected**; it needs official sandbox credentials and documentation and must not be described as ready before ABDM's approval.

## Load test

```powershell
npm run build
npx next start -p 3100
npm run load-test -- --base http://demo-small.localhost:3100 --seconds 20 --concurrency 20
```

It reads public pages and the health check only. Write concurrency (one slot, bed, batch, payment, claim, ambulance) is proved by the integration tests.
