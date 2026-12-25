# Security review (first release)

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
- ✅ WhatsApp credentials field encrypted, only last 4 shown (no panel credentials collected yet).
- ✅ Logs redact names, phones, emails, message bodies, tokens, clinical text, DB URLs; inbound WhatsApp text deleted after processing.
- ❌ Sentry SDK not wired (see operations guide).

## WhatsApp
- ✅ Webhook: long random key, signature verification when supported, optional IP allowlist, body limit, duplicates ignored, rejections stored without text.
- ✅ 24-hour window, approved templates, filled variables, consent, STOP/BAND KARO, no diagnosis or test names in text.
- ✅ Outbox in the same transaction; SKIP LOCKED; never resends on unknown delivery.

## Open items before selling widely
1. Penetration test by an independent tester.
2. Wire error reporting (Sentry or similar) with the same scrubbing.
3. Lawyer review of privacy policy and consent texts (the UI makes no legal-compliance claim).
4. Accountant confirmation of tax rates and HSN/SAC codes (they are settings, not code).
5. Panel provider API document, then build `PanelProvider`.
