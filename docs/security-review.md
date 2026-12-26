# Security review (final, after Phase 12)

Status: ✅ done and tested · ⚠️ done, not automatically tested · ❌ not done

## Tenancy and access
- ✅ Client found from the hostname on the server; browser never supplies a client id (`shared/tenancy`, `classifyHost`).
- ✅ Membership + active staff checked on **every** page, action and API call (`loadClinicContext`). Cross-client sign-in refused (e2e test).
- ✅ Separate database per client; control database has no patient data. Isolation test: data in client A invisible in B.
- ✅ Module checked in menu, page, action/API (`checkAccess`), and worker (`runTenantJob`).
- ✅ Permissions are actions; roles editable; nobody can grant permissions they lack; last owner protected (tests).
- ✅ Reception has no clinical-notes permissions by default (unit test).
- ✅ Super admin/support: only on `admin.<host>`, 2FA required, cannot open patient records without a client-approved, time-limited grant; each access logged (`SupportAccessLog`).
- ✅ Expired plan → notice → read-only; export always allowed; nothing deleted for non-payment.

## Authentication
- ✅ Better Auth sessions (12 h), host-only cookies with `setu` prefix, Secure on HTTPS.
- ✅ Two-step (TOTP + backup codes) enforced for owner, admin, super admin (e2e owner journey).
- ✅ Session list with remote sign-out; sign-out of all other devices; password change revokes other sessions.
- ✅ Idle screens sign out after 15 minutes.
- ✅ Self sign-up disabled; staff created by owner/admin/super admin.
- ✅ Passwords ≥ 12 chars, common passwords blocked.

## Web protections
- ✅ CSP with per-request nonce (`src/proxy.ts`), `frame-ancestors 'none'`, X-Frame-Options DENY, nosniff, HSTS, Referrer-Policy, Permissions-Policy, COOP.
- ✅ CSRF: Server Actions are origin-checked by Next.js; cookie-authenticated route handlers are GET-only reads; public POST endpoints carry no session.
- ✅ Rate limits: sign-in/2FA (Better Auth, database store), public booking, webhooks, PDF downloads, document links, TV feed.
- ⚠️ `style-src 'unsafe-inline'` kept for chart/inline styles; scripts are nonce-only.

## Data
- ✅ Strict Zod on every entry point; unknown fields rejected; server derives role, client, price, total, creator, status.
- ✅ Money in integer paise; DB check constraint keeps `due = total − credit − paid + refunded`.
- ✅ Immutable signed prescriptions, final invoices, payments, refunds, credit notes, certificates; append-only audit logs — all enforced by database triggers (tests try direct SQL).
- ✅ Optimistic locking on shared records.
- ✅ Double booking prevented by an exclusion constraint (50 parallel requests → 1 booking).
- ✅ Idempotency keys on registration, booking, tokens, invoices, payments, refunds.

## Files
- ✅ Private storage; random keys; real type from content; size limit; empty/damaged/password-protected/executable rejected; EXIF removed by re-encoding.
- ✅ Permission checked before each short-lived link (5 min); document views audited.
- ✅ Patient document links: 24 h expiry, date-of-birth check, 5 attempts.

## Secrets and logs
- ✅ Env validated at start-up (`instrumentation.ts`, worker).
- ✅ Client DB URLs encrypted with versioned AES-256-GCM keys; rotation supported (old versions stay readable).
- ✅ WhatsApp panel login (email and password) stored only encrypted (AES-256-GCM key ring); the screen shows a masked email; the password is never shown, logged or put in the audit log. The login is checked against the panel before it is saved. Panel tokens live only in process memory.
- ✅ Logs redact names, phones, emails, message bodies, tokens, clinical text, DB URLs; inbound WhatsApp text deleted after processing.
- ❌ Sentry SDK not wired (see operations guide).

## WhatsApp
- ✅ Webhook: long random key, signature verification when supported, optional IP allowlist, body limit, duplicates ignored, rejections stored without text.
- ✅ 24-hour window, approved templates, filled variables, consent, STOP/BAND KARO, no diagnosis or test names in text.
- ✅ Outbox in the same transaction; SKIP LOCKED; never resends on unknown delivery.
- ✅ Panel provider (Synqer API) has no idempotency key: a timeout, dropped connection or 5xx while sending is failed as SEND_UNCERTAIN and never resent automatically; staff must give a reason ("checked the panel report") before retrying. Only errors that prove nothing was queued (refused connection, 401/403, low balance, 502) are retried.
- ✅ Provider error messages are matched to codes and never stored (they may echo numbers). Requests use `redirect: "error"`, a 20-second timeout and `https` in production (`WHATSAPP_PANEL_BASE_URL`).
- ✅ Campaigns reach only numbers whose latest marketing consent is "yes" and that have not sent STOP; consent is checked again just before each batch. Login-code templates cannot be used for campaigns (database check). Staff confirm the count (and estimated cost) with a written reason; audited.
- ✅ Automated tests use a fake panel; no test calls the real panel.

## Hospital modules (Phases 9–11)
- ✅ One patient per bed and one active admission per patient: database exclusion constraint and partial unique index (parallel admission test).
- ✅ MAR, nursing notes, monitoring chart, MLC records and addenda, OT consumables, equipment service logs and claim documents are append-only (database triggers; tests try direct SQL).
- ✅ Signed discharge summary, signed operative note, closed surgeries, settled claims and issued/discarded blood units cannot change (triggers).
- ✅ OT room, surgeon and anaesthetist double booking refused by exclusion constraints (10 parallel bookings → 1).
- ✅ Emergency override (incomplete checklist, missing consent) only with `ot.emergency-override` and a written reason, audited.
- ✅ Insurance: total claims can never exceed the final bill (row locks; 5 parallel claims → 1); insurer money is never refunded to the patient; patient dues exclude the part the insurer is still expected to pay.
- ✅ One ambulance on one trip at a time (partial unique index; 6 parallel dispatches → 1).

## Multi-branch (Phase 12)
- ✅ The working branch comes from a cookie but is re-checked on every request against the person's allowed branches; a forged value falls back to the home branch (test).
- ✅ Bills, admissions, beds and emergency cases of another branch are refused in services (as "not found") for finalise, payment, refund, credit note, admit, discharge, transfer, triage and close (tests); detail pages and invoice PDFs check the branch too.
- ✅ Queues, appointment lists, bill lists, bed boards, nursing station and emergency board show only the working branch.
- ⚠️ Patients, doctors, catalogues, lab and pharmacy stock are shared by all branches by design. Confirm before opening a second branch.

## Patient app (Phase 12)
- ✅ Sign-in by WhatsApp code only to numbers that belong to a registered patient; the reply is identical for unknown numbers (no enumeration).
- ✅ Codes: 6 digits from a CSPRNG, stored only as an HMAC keyed with AUTH_SECRET, 5-minute expiry, single use, locked after 5 wrong tries, at most 3 per number per 15 minutes, plus IP rate limits.
- ✅ Session token is random (256-bit), stored as SHA-256, httpOnly cookie limited to `/app`, 30-day expiry, revocable; it grants no staff permission.
- ✅ Only final bills, signed prescriptions and approved lab reports are shown; every document request re-checks that the record belongs to the signed-in number (unknown id → 404).
- ✅ Service worker caches only the offline page and static build files; patient pages and PDFs are never stored on the phone. CSP adds only `worker-src 'self'` and `manifest-src 'self'`.
- ⚠️ The login code sits in the outbox message payload until it is sent (needed to send it). It expires in 5 minutes and is single use.

## Extensions
- ✅ Video rooms use long random names; the provider is behind an interface; nothing is called unless `VIDEO_PROVIDER` is set. The mock room page works only with the mock provider.
- ✅ ABDM: only a not-configured adapter exists and the screen says it is not ready. No endpoint or signing method was guessed.

## Dependencies (npm audit, production)
- ✅ Unused `nodemailer` removed.
- ⚠️ The `prisma` CLI (dev/build only) reports advisories through `@prisma/config` → `effect` and `mysql2`. The server does not load these at runtime (generated client + `@prisma/adapter-pg`). The fix needs Prisma 8, which Better Auth's Prisma adapter does not support yet. Re-check when it does.

## Open items before selling widely
1. Penetration test by an independent tester.
2. Wire error reporting (Sentry or similar) with the same scrubbing.
3. Lawyer review of privacy policy and consent texts (the UI makes no legal-compliance claim).
4. Accountant confirmation of tax rates and HSN/SAC codes (they are settings, not code).
5. Panel adapter is built from the provider's guide and Postman collection. Still to verify with a real panel account: one test message per template, the `queued`/`debited` fields, and whether authentication (OTP) templates with a copy-code button can be sent (the API takes no button values).
6. ABDM sandbox credentials and official documentation, then the real ABDM adapter and its approval.
7. Answers to `docs/hospital-workflow-questions.md` from a doctor, a nurse and a billing manager.
