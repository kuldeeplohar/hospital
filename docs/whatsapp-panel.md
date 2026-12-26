# WhatsApp panel (Synqer API): setup and use

Built from the provider's own guide (`whatsapp_messaging_api_guide.pdf`) and Postman collection. No endpoint, field or header was guessed.

| Step | Request used |
|---|---|
| Login | `POST /user/api/v1/login` `{username, password}` → `userToken`, `refreshToken` |
| Token renew | `POST /user/api/v1/refresh-token` `{refreshToken}` (on a 401, once; then a fresh login) |
| Approved templates | `GET /user/api/v1/whatsapp/templates?limit=100&after=…` |
| Send | `POST /user/api/v1/whatsapp/send/bulk` `{contacts, templateId, campaignName, params.bodyParams}` |

The token goes in the `userToken` header without `Bearer`. Origin: `WHATSAPP_PANEL_BASE_URL` (default `https://backend-v2.synqer.io`).

## What this provider can and cannot do

| Can | Cannot (so the app switches it off) |
|---|---|
| Send approved templates to one or many numbers | Free-text messages, buttons, documents |
| List approved templates | Forward incoming patient messages (so WhatsApp booking, the bot and staff replies stay off) |
| Report queued / not queued / charge per send | Confirm delivery (only "queued"; delivery is in the panel's report) |
| | Idempotency key (a repeated request can send and charge twice) |

## Setup (Hinglish)

1. **Panel mein templates approve karwayein.** Har message ke liye ek UTILITY template banayein, jaise:
   - appointment confirmation: `{{1}}: {{2}} ke saath aapka appointment {{3}} ke liye book hai. Ref: {{4}}.`
   - reminder, cancel, follow-up, bill ready, prescription ready, report ready, video link
   - login code: panel mein jo OTP/authentication format mile, usme sirf `{{1}}` = code rakhein
   - Template mein koi beemari, test ka naam ya dawai na likhein.
2. **Clinic Setu → WhatsApp** kholein (role mein `whatsapp.manage` hona chahiye).
3. Settings mein provider **WhatsApp panel** chunein. Phir **Panel login** box mein panel ka email aur password daalkar **Check and save** dabayein. Login galat hua to save nahi hoga. Password encrypted rehta hai aur dobara kabhi nahi dikhta.
4. **Load approved templates** dabayein. Har message (jaise `appointment_reminder`, English/Hindi) ke saamne approved template chunein. Phir `{{1}}`, `{{2}}`… mein kya jaayega (clinic name, doctor, date-time…), woh chunein aur **Save** karein. Hindi template na ho to English wala jaayega.
5. **Send test** se apne number par ek test bhejein. Yeh asli message hai, iska paisa lag sakta hai.
6. Worker chalu rakhein (`npm run worker`). Outbox har minute khali hota hai.

## Rozana kya dikhega

- **Mahine ka kharcha**: WhatsApp page ke upar is mahine ke message aur provider ka charge.
- **Laal banner**: balance kam, plan khatam, login kharab ya sender number set nahi. Balance recharge hone par rukhe message apne aap chale jaate hain (lagbhag 30 minute tak dobara koshish hoti hai, phir FAILED, jise Retry kar sakte hain).
- **SEND_UNCERTAIN**: panel ne saaf jawab nahi diya (timeout ya server error). Message shayad chala gaya ho. System ise khud dobara nahi bhejta. Pehle panel ki campaign report dekhein; agar nahi gaya to **Retry** dabakar kaaran likhein.
- **TEMPLATE_NOT_MAPPED**: us message ke liye template nahi joda gaya. Step 4 karein, phir Retry.

## Campaigns (`/whatsapp/campaigns`)

Health camp, chhutti ki soochna jaisi baatein un patients ko bhejne ke liye jinhone **marketing anumati** di hai aur STOP nahi likha.

1. **New campaign**: naam, approved template, `{{n}}` ki values, kise bhejna hai (sab ya pichhle 3/6/12/24 mahine mein aaye), branch, aur bhejne ka samay (khali chhodein to turant).
2. **Count patients** se ginti dekhein. Draft save karein, phir apne number par test bhejein.
3. **Start campaign**: ginti (aur pichhle daam se andaazan kharcha) dikhegi. Kaaran likhkar pakka karein.
4. 100-100 numbers ke batch har minute jaate hain. Har batch se pehle anumati dobara jaanchi jaati hai; jo beech mein STOP likh de, use chhod diya jaata hai.
5. Batch ka nateeja: Sent, Failed (Retry ho sakta hai) ya **Result unknown** (Retry se pehle panel report dekhein aur kaaran likhein).

Authentication (OTP) template campaign mein nahi chal sakta; yeh database bhi rokta hai.

## Still to verify with a real panel account

- One test message per linked template (the app was tested only against a fake panel that follows the guide).
- The exact `queued`, `unqueued` and `debited` values the live panel returns.
- Authentication (OTP) templates: WhatsApp usually needs the code in a copy-code button too, and this API takes no button values. If the login-code template fails, use the panel's advice for OTP templates.
- Delivery and read receipts: the API offers no webhook or report endpoint, so the app shows "accepted" only.
