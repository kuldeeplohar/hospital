# Report: WhatsApp panel (Synqer API) and campaigns

Source: the provider's guide `whatsapp_messaging_api_guide.pdf` and `WhatsApp_Client_API.postman_collection.json`. Setup steps are in `docs/whatsapp-panel.md`.

## Built
- **Panel adapter** `src/integrations/whatsapp/synqer.provider.ts`:
  - login and token refresh; tokens are kept only in memory
  - approved-template list with paging
  - template sending and bulk sending
  - reads `queued`, `unqueued` and `debited` from each send
  - maps the guide's status codes to error codes
- **Safe retries:** this API has no idempotency key.
  - An unclear send (timeout, dropped connection, 5xx) becomes `SEND_UNCERTAIN` and is never resent automatically.
  - Staff retry it only after giving a reason.
  - Errors that prove nothing was queued are retried with backoff.
- **Template linking** (`panel-mapping.ts`): each of our 10 messages, per language, is linked to an approved panel template.
  - Staff choose which of our values fills `{{1}}`, `{{2}}`…; the panel template may use fewer values or repeat one.
  - Each link is checked against the panel's live template before saving.
  - Hindi falls back to English. Values are cleaned of new lines.
- **WhatsApp screen:**
  - Login: "Check and save" saves the login only if it works, encrypted, and shows a masked email.
  - Load templates, link them and send a test message.
  - The month's message count and provider charge.
  - A red banner for low balance, expired plan, broken login or no sender.
  - Retrying a message that may already have gone needs a written reason.
- **Charge per message:** `OutboxMessage.costCentiPaise` (in 1/100 paise).
- **Campaigns** (`/whatsapp/campaigns`):
  - One approved template to patients whose latest marketing consent is "yes" and who have not sent STOP.
  - Optional filters: last visit (3, 6, 12 or 24 months) and branch.
  - Optional schedule, a test send to yourself, count confirmation with a reason (and an estimated cost from the last price).
  - Batches of 100 numbers, consent checked again before each batch.
  - Cancel and batch retry; unclear batches need a reason.
  - Worker job `whatsapp.campaigns` runs every minute.
- **Migration** `0011_whatsapp_panel_campaigns`: the campaign, recipient and batch tables, plus the cost column. Database checks cover phone format, batch size 1–100, non-negative counts and costs, and no authentication templates in campaigns.
- **Mock provider:** now also lists a demo template catalogue and sends broadcasts, so campaigns work offline in the demo.
- **Env:** `WHATSAPP_PANEL_BASE_URL` (default `https://backend-v2.synqer.io`, must be https in production).
- **Fixed on the way:** the mock test phone crashed in current Chrome because `scrollIntoView` now returns a Promise. The doctor e2e journey fetched the PDF through Node, which on this machine no longer resolves `*.localhost`; it now fetches inside the browser.

## Checks
| Check | Result |
|---|---|
| Typecheck, lint | clean |
| Unit tests | 68 passed (15 new for the adapter and mapping) |
| Integration tests (real PostgreSQL) | 134 passed in 21 files (8 new for the panel through the outbox and for campaigns) |
| Browser tests | 17 passed (1 new: panel setup screen and a campaign draft, mock only) |
| Production build | passed |

No test calls the real panel: the adapter tests use a fake panel built from the guide.

## Not verified
- A real send with a real panel account. The fake panel follows the guide, but the live `queued` and `debited` values and the error message wording are unconfirmed.
- Authentication (OTP) templates. WhatsApp usually needs a copy-code button value, and this API takes none. If the patient-app login code fails on the panel, use the panel's advice for OTP templates.
- Delivery and read status. The API has no webhook or report endpoint, so the app shows "accepted" only.

## Manual test steps (Hinglish)
1. Owner login karke `/whatsapp` kholein. Settings mein provider **WhatsApp panel** chunkar Save karein. "Panel login" box dikhega.
2. Panel ka email aur password daalkar **Check and save** dabayein. Galat password par laal error aayega aur kuch save nahi hoga.
3. **Load approved templates** dabayein. `appointment_reminder` (English) ke liye template chunein, `{{1}}` clinic, `{{2}}` doctor, `{{3}}` date-time rakhkar Save karein.
4. **Send test** mein apna number daalein, checkbox lagakar Send karein. Phone par message aana chahiye.
5. Kal ka ek appointment book karein. Worker chalne par outbox mein SENT dikhega aur upar mahine ka kharcha badhega.
6. `/whatsapp/campaigns` mein draft banayein: health camp template, values bharein, **Count patients**, Save draft. Apne number par test bhejein, phir Start karein (kaaran likhna padega).
7. Provider wapas **Mock** karke Save karein, taaki demo phir test phone se chale.
