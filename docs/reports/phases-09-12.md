# Phase reports 9–12

Checks run at the end (26 Dec 2026, Windows, embedded PostgreSQL 19 beta):

| Check | Result |
|---|---|
| `npx tsc --noEmit` | clean |
| `npx eslint .` | clean |
| Unit tests (`vitest --project unit`) | 53 passed |
| Integration tests on real PostgreSQL (`vitest --project integration`) | 126 passed in 20 files |
| Playwright (desktop + phone) | 16 passed |
| `next build` (production) | passed |
| Load test (production server, public pages, 20 s) | 20 clients: ~100 req/s, 0 errors, p95 ≈ 310 ms · 50 clients: ~116 req/s, 0 errors, p95 ≈ 700 ms (one laptop, single Node process) |
| `npm audit --omit=dev` | only Prisma CLI advisories (build-time, see security review) |

Commits: Phase 9 `d162336`, Phase 10 `9691884`, Phase 11 `5e53271`, Phase 12 (this commit).

---

## Phase 9 — IPD, beds and nursing

**Built:** wards and beds, bed board, admission with optional advance, transfer, midnight-census bed charges (daily job `ipd.daily-charges`, 00:10 IST, idempotent), discharge with final bill, medicine orders and MAR, nursing notes and handover, vitals, signed discharge summary, nursing station. Files: `src/modules/ipd/*`, `src/app/(clinic)/ipd/*`, `src/app/(clinic)/nursing/page.tsx`, migration `0007_ipd_nursing`.

**Validation:** Block — occupied/blocked/uncleaned bed, second active admission, discharge before admission, transfer to the same bed, medicine without an active order, same dose twice, time in the future. Warn (reason) — discharge with dues or pending reports, early/late dose (60 min).

**Done when:** one bed cannot hold two patients (exclusion constraint; 8 parallel admissions → 1) and the final bill matches the full bed history (test with an ICU transfer).

**Fixed during browser check:** same-day discharge made no bill (charges were read outside the transaction); medicine orders now stop at discharge; final-bill link on discharged admissions.

**Manual test (Hinglish):** Hospital demo mein doctor se login karein → *IPD & beds* → patient search karke bed chunein, advance daalein → *Admit*. Bed board par bed "Occupied" dikhega. Admission kholein → dawa order karein (08:00, 20:00) → *Discharge*. Bill ka link aayega, bed "Cleaning" ho jayega.

## Phase 10 — Emergency, ICU and operation theatre

**Built:** emergency board (untriaged first, then severity), registration with no required details (unknown patient), identification later by editing or merging the record (all ER data stays), five-level triage, MLC record (append-only, addenda), monitoring chart for ER and ICU (also on the IPD page), OT calendar per theatre, consent with stored text version, three-phase safety checklist, emergency override, signed operative note, consumables and surgery charge on the patient's encounter (admission bill when admitted). Files: `src/modules/emergency/*`, `src/modules/ot/*`, `src/app/(clinic)/emergency/*`, `src/app/(clinic)/ot/*`, migration `0008_emergency_ot`.

**Validation:** Block — theatre, surgeon or anaesthetist busy (exclusion constraints; 10 parallel bookings → 1), starting without sign-in and time-out checklists, finishing without sign-out, impossible vitals, future times, second MLC. Warn — missing consent (only `ot.emergency-override` may continue, with a reason), out-of-range monitoring values.

**Done when:** an emergency patient is treated first and registered fully later without losing data (test: unknown patient → triage → monitoring → MLC → merged into the real record → everything visible on the real patient).

**Manual test (Hinglish):** *Emergency & ICU* → bina kuch bhare *Register and treat* dabayein → case kholein → *Red* triage → SpO2 84 daalein → reason maangega → save. *Operation theatre* → patient, theatre, surgeon chun kar surgery book karein → checklist tick karein → consent bharein → *Start surgery*.

## Phase 11 — Insurance and hospital services

**Built:** insurers/TPAs with required document lists, patient policies, pre-authorisation, claims (draft, documents, submit, queries, decision, settlement with TDS, shortfall, cancel), dues split shown on the bill, claim page, IPD page and patient app; blood bank, ambulance, diet with kitchen list, equipment service with daily job `store.equipment-service-due` (06:30 IST). Files: `src/modules/insurance/*`, `src/modules/store/*`, billing changes, `src/app/(clinic)/insurance/*`, `src/app/(clinic)/store/*`, migration `0009_insurance_services`.

**Validation:** Block — expired policy on the service date, total claims above the final bill (row locks; 5 parallel claims → 1), missing required documents, approved above claimed, settlement above approved or above the bill due, patient payment of the insurer's share, refunding insurer money; expired, incompatible or already issued blood; vehicle already on a trip; diet for a discharged patient; service date in the future. Warn — claim above approved pre-auth, patient blood group differs from the unit.

**Done when:** patient dues and insurer dues are always separate and correct (test walks claim → partial approval → settlement with TDS → shortfall to patient; rejected claim returns the full due to the patient).

**Manual test (Hinglish):** *Insurance / TPA* → demo claim CL-2026-00001 kholein → "Who pays what" mein insurer ₹2,560 aur patient ₹640 dikhega. Bill par patient sirf ₹640 tak hi pay kar sakta hai. *Store & services* mein blood unit issue karein (crossmatch Compatible), ambulance bhejein, equipment ki service record karein.

## Phase 12 — Extensions and scale

**Built:**
- **Multi-branch:** branch list and creation, staff ↔ branch access, working-branch switcher (cookie re-checked every request), branch filters on queues, appointments, bills, bed board, nursing and emergency board, branch checks in billing, IPD and emergency services and in detail pages and PDFs.
- **Patient app** (`/app`): WhatsApp code sign-in, family members, appointments, prescriptions, lab reports, bills, PDFs, per-clinic manifest, service worker with an offline page only.
- **Video consultation:** `VideoProvider` interface, mock and self-hosted Jitsi providers, one room per appointment, link sent on WhatsApp.
- **ABHA/ABDM:** `AbdmGateway` interface and a not-configured adapter; status screen states it is not ready.
- **Load test** script and results (above); **final security review** (`docs/security-review.md`); unused `nodemailer` removed.

Files: `src/modules/core/services/branch.service.ts`, `src/app/(clinic)/settings/branches/*`, `src/modules/patient-app/*`, `src/app/(patient)/app/*`, `src/modules/video/*`, `src/integrations/video/*`, `src/integrations/abdm/*`, `public/app-sw.js`, `scripts/load-test.ts`, migration `0010_patient_app_branches`.

**Done when:** branch permissions are tested — forged branch cookie falls back to the home branch; another branch's bills, beds, admissions and emergency cases are refused for every write; lists show only the working branch (`src/modules/core/branches.int.test.ts`).

**Manual test (Hinglish):** Super admin se hospital client ke liye *extensions* module chalu karein → owner se *Branches* mein nayi shakha banayein → staff ko shakha dein → upar shakha badlein; doosri shakha ke bill/queue nahi dikhenge. Phone par `demo-hospital.localhost:3000/app` kholein → mobile number daalein → WhatsApp code (dev mein `/whatsapp/test-phone`, worker chalu hona chahiye) → records dekhein → *Add to home screen*.

## Not verified / not done

- Service worker does not register inside the desktop app's built-in browser pane ("unknown error when fetching the script"); it does register in Playwright's Chromium (e2e test). Check once on a real Android phone over HTTPS.
- Patient app shows lab reports but not radiology reports yet.
- Branch scoping covers billing, OPD queue, appointments, IPD, nursing and emergency. Pharmacy stock, lab, OT theatres, HR and accounts are not split by branch yet.
- Insurance package rates, co-pay and room-rent limits are not calculated (see workflow questions 29).
- OT consumables are billed but not deducted from pharmacy stock (question 19).
- Real video provider and ABDM adapter need your server/credentials and official documentation.
- Docker/MinIO/S3 path still untested on this machine (no Docker); Sentry not wired.

## What I need from you next

1. Answers to `docs/hospital-workflow-questions.md` (doctor, nurse, billing manager).
2. Panel WhatsApp provider API document (to build `PanelProvider`).
3. ABDM sandbox credentials and official documentation, if you want ABHA linking.
4. A self-hosted Jitsi (or other provider) URL if you want video consultations.
