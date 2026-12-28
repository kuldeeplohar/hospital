# Hospital ke liye WhatsApp guide (Clinic Setu + Synqer panel)

Yeh guide batati hai ki localhost par sab kaise chalayein, panel mein template kaise banayein, unhe Clinic Setu se kaise jodein, aur hospital mein roz kaun kya kare.

---

## 1. Local par chalana

Teen cheezein chalni chahiye, har ek apne alag terminal mein:

```powershell
npm run db:local
```
```powershell
npm run dev
```
```powershell
npm run worker
```

| Kya | Kaam | Band ho to |
|---|---|---|
| `db:local` | Database (port 5433) | Kuch nahi chalega |
| `dev` | Website, http://localhost:3000 | Screen nahi khulegi |
| `worker` | Har minute message bhejna, reminder, raat ke bed charge | Message outbox mein ruke rahenge |

Pata:
- Hospital demo: http://demo-hospital.localhost:3000
- Super admin: http://admin.localhost:3000
- Demo password: `.env` ka `DEMO_PASSWORD`, nahi to seed wala default (`scripts/seed-demo.ts` mein likha hai)

**Pehli baar owner login:** owner aur super admin ke liye two-step verification zaroori hai.
1. Phone par Google Authenticator ya Microsoft Authenticator install karein.
2. Login ke baad "Start setup" par apna password daalein.
3. Screen par dikh raha code authenticator app mein daalein (ya QR scan karein).
4. App mein aaya 6 digit code daalkar Verify karein.

---

## 2. Pehle mock se seekhein (muft, koi asli message nahi)

Demo hospital mein provider **Mock** hai. Message asli WhatsApp par nahi jaate, `/whatsapp` page ke "Test phone" mein dikhte hain.

1. `owner@demo-hospital.test` se login karein.
2. Reception ya Appointments mein kisi demo patient ka appointment book karein.
3. `/whatsapp` kholein. Outgoing messages mein `appointment_confirmation` SENT dikhega.
4. Test phone mein us patient ka number daalein. Message ka text dikhega.

> ⚠️ **Demo clinic par asli panel mat jodiye.** Demo patients ke number banaye hue hain (`+91 90000…`), lekin aise number asal mein kisi aur ke ho sakte hain. Panel jodte hi reminder aur bill ke message un anjaan logon ko chale jaayenge, aur paisa bhi lagega. Asli test ke liye section 5 ka tareeka apnaayein.

---

## 3. Panel mein template banana

### 3.1 Template ke niyam

WhatsApp (Meta) har template khud check karta hai. Yeh galtiyan aam taur par reject hoti hain:

| Niyam | Galat ❌ | Sahi ✅ |
|---|---|---|
| Template `{{1}}` se shuru ya `{{n}}` par khatam na ho | `{{1}}: aapka bill taiyaar hai: {{3}}` | `Namaste! {{1}} mein aapka bill taiyaar hai: {{3}} Dhanyavaad.` |
| Do variable saath-saath na hon | `{{2}} {{3}}` | `{{2}} ke saath {{3}} ko` |
| Variable ke hisaab se text kaafi ho | `Soochna: {{1}} {{2}}` | Poora vaakya likhein |
| Template mein beemari, test ka naam ya dawai na ho | "aapki sugar report" | "aapki report" |
| Naam chhote akshar aur `_` mein | `Bill Ready` | `bill_ready_hi` |

Har template submit karte samay har `{{n}}` ke liye ek namoona value deni padti hai (jaise `City Hospital`, `Dr. Mehta`, `27 Dec, 10:30 AM`).

**Category:**
- **UTILITY:** appointment, bill, report, parcha, video. Yeh saste hote hain aur marketing ki seema mein nahi rukte.
- **MARKETING:** sirf feedback aur campaign.
- **AUTHENTICATION:** sirf patient app ka login code.

### 3.2 Panel mein banane ka aam tareeka

Synqer panel ki screen ka naam thoda alag ho sakta hai. Aam taur par:
1. Panel mein login karein, phir **Templates → Create / New template**.
2. Naam (jaise `appointment_booked_hi`), category, language aur body text daalein.
3. Har `{{n}}` ki namoona value bharein, phir **Submit for approval**.
4. Status **APPROVED** hone ka intezaar karein (kuch minute se kuch ghante). Sirf approved templates hi Clinic Setu mein dikhte hain.

### 3.3 Copy karne layak templates (hospital ke liye)

Har template ke neeche likha hai ki Clinic Setu mein `{{1}}`, `{{2}}` par kya chunna hai.

**1. Appointment book hua**
Clinic Setu message: `appointment_confirmation` · Category: UTILITY
```
Namaste! {{1}} mein {{2}} ke saath aapka appointment {{3}} ke liye book ho gaya hai. Booking number: {{4}}. Kripya samay se 10 minute pehle aayein.
```
Jodna: {{1}} = Clinic name, {{2}} = Doctor, {{3}} = Date and time, {{4}} = Reference

**2. Appointment ki yaad (20–24 ghante pehle, apne aap)**
`appointment_reminder` · UTILITY
```
Namaste! Yaad dila rahe hain ki {{1}} mein {{2}} ke saath aapka appointment {{3}} ko hai. Na aa sakein to kripya hospital ko bata dein.
```
Jodna: Clinic name, Doctor, Date and time

**3. Appointment cancel**
`appointment_cancelled` · UTILITY
```
Namaste! {{1}} mein {{2}} ka aapka appointment cancel ho gaya hai. Naya samay lene ke liye hospital se sampark karein.
```
Jodna: Clinic name, Date and time

**4. Dobara dikhane ki yaad (ek din pehle subah 9 baje)**
`follow_up_reminder` · UTILITY
```
Namaste! {{1}} se sandesh: {{2}} ne aapko {{3}} ko dobara dikhane ke liye bulaya hai. Appointment ke liye hospital ko call karein.
```
Jodna: Clinic name, Doctor, Date

**5. Bill taiyaar (OPD bill ya IPD final bill)**
`bill_ready` · UTILITY
```
Namaste! {{1}} mein aapka {{2}} ka bill taiyaar hai. Bill dekhne ke liye yeh link kholein: {{3}} Dhanyavaad.
```
Jodna: Clinic name, Amount, Link

**6. Parcha (prescription) taiyaar**
`prescription_ready` · UTILITY
```
Namaste! {{1}} mein aapka parcha taiyaar hai. Yeh link kholein: {{2}} Kholne ke liye apni janm tithi daalni hogi.
```
Jodna: Clinic name, Link

**7. Lab / X-ray report taiyaar**
`report_ready` · UTILITY
```
Namaste! {{1}} mein aapki report taiyaar hai. Yeh link kholein: {{2}} Kholne ke liye apni janm tithi daalni hogi.
```
Jodna: Clinic name, Link

**8. Video consultation link**
`video_link` · UTILITY
```
Namaste! {{1}} mein {{2}} ke saath aapka video consultation {{3}} ko hai. Samay par is link se judein: {{4}} Dhanyavaad.
```
Jodna: Clinic name, Doctor, Date and time, Link

**9. Feedback maangna (sirf marketing anumati wale patients ko)**
`review_request` · MARKETING
```
Namaste! {{1}} aane ke liye dhanyavaad. Apni raay yahan dein: {{2}} Aise sandesh band karne ke liye hospital ko bata dein.
```
Jodna: Clinic name, Link

**10. Patient app login code**
`login_code` · AUTHENTICATION
Meta authentication template ka text khud tay karta hai, jaise "{{1}} is your verification code". Clinic Setu mein sirf {{1}} = Login code jodein.
> ⚠️ Authentication template ke saath aksar "Copy code" button hota hai, aur yeh panel API button ki value nahi bhejta. Isliye yeh fail ho sakta hai. Pehle apne number par **Send test** karke dekhein. Fail ho to panel provider se poochhein ki OTP template API se kaise bhejein.

**Campaign ke liye (MARKETING):**
```
Namaste! {{1}} ki taraf se soochna: {{2}} ko muft swasthya jaanch shivir lagega. Zyada jaankari ke liye hospital se sampark karein.
```
Campaign banate samay {{1}} aur {{2}} ki value aap khud likhte hain (jaise "City Hospital", "Ravivaar 5 Jan, subah 9 se 1").

> **Bhasha:** abhi Clinic Setu ke saare automatic message English wali row se jaate hain, aur Hindi row na ho to English wala template use hota hai. Isliye har message ki **English row zaroor jodein**. Template ka text aap Hinglish ya Hindi mein likh sakte hain; isse kuch nahi bigadta.

### 3.4 English aur Hindi (Devanagari) templates

Panel mein har ek ko do baar banaiye: naam ke aage `_en` (Language: English) aur `_hi` (Language: Hindi). Category sabki **UTILITY**.
Clinic Setu mein jodte samay `{{1}}`, `{{2}}`… par neeche likhi value chuniye. Dono bhasha mein kram ek hi hai.

**1. `appointment_confirmation`**: {{1}} Clinic name, {{2}} Doctor, {{3}} Date and time, {{4}} Reference
```
Hello! Your appointment at {{1}} with {{2}} is confirmed for {{3}}. Booking reference: {{4}}. Please arrive 10 minutes early.
```
```
नमस्ते! {{1}} में {{2}} के साथ आपका अपॉइंटमेंट {{3}} के लिए बुक हो गया है। बुकिंग नंबर: {{4}}। कृपया समय से 10 मिनट पहले आएँ।
```
Namoona: `Ganga Care Hospital`, `Dr. Mehta`, `27 Dec 2026, 10:30 AM`, `APT-1024`

**2. `appointment_reminder`**: {{1}} Clinic name, {{2}} Doctor, {{3}} Date and time
```
Hello! This is a reminder of your appointment at {{1}} with {{2}} on {{3}}. If you cannot come, please inform us.
```
```
नमस्ते! याद दिला रहे हैं कि {{1}} में {{2}} के साथ आपका अपॉइंटमेंट {{3}} को है। न आ सकें तो कृपया हमें बता दें।
```

**3. `appointment_cancelled`**: {{1}} Clinic name, {{2}} Date and time
```
Hello! Your appointment at {{1}} on {{2}} has been cancelled. Please contact us to book a new time.
```
```
नमस्ते! {{1}} में {{2}} का आपका अपॉइंटमेंट रद्द हो गया है। नया समय लेने के लिए कृपया हमसे संपर्क करें।
```

**4. `follow_up_reminder`**: {{1}} Clinic name, {{2}} Doctor, {{3}} Date
```
Hello! Message from {{1}}: {{2}} has asked you to visit again on {{3}}. Please call us to book your appointment.
```
```
नमस्ते! {{1}} से संदेश: {{2}} ने आपको {{3}} को दोबारा दिखाने के लिए बुलाया है। अपॉइंटमेंट के लिए कृपया हमें कॉल करें।
```

**5. `bill_ready`**: {{1}} Clinic name, {{2}} Amount, {{3}} Link
```
Hello! Your bill from {{1}} for {{2}} is ready. You can view it here: {{3}} Thank you.
```
```
नमस्ते! {{1}} में आपका {{2}} का बिल तैयार है। बिल देखने के लिए यह लिंक खोलें: {{3}} धन्यवाद।
```

**6. `prescription_ready`**: {{1}} Clinic name, {{2}} Link
```
Hello! Your prescription from {{1}} is ready. Open it here: {{2}} You will need your date of birth to open it.
```
```
नमस्ते! {{1}} में आपका पर्चा तैयार है। यह लिंक खोलें: {{2}} खोलने के लिए अपनी जन्म तारीख डालनी होगी।
```

**7. `report_ready`**: {{1}} Clinic name, {{2}} Link
```
Hello! Your report from {{1}} is ready. Open it here: {{2}} You will need your date of birth to open it.
```
```
नमस्ते! {{1}} में आपकी रिपोर्ट तैयार है। यह लिंक खोलें: {{2}} खोलने के लिए अपनी जन्म तारीख डालनी होगी।
```

> **Hindi message bhejne hain?** Abhi system har message ke liye English row hi use karta hai. Agar sab patients ko Hindi mein bhejna hai, to Clinic Setu ki **English row mein `_hi` wala template** chun lijiye. Kram (`{{1}}`, `{{2}}`…) dono mein ek hi hai, isliye kuch aur badalna nahi padega.

---

## 4. Clinic Setu mein jodna

1. Owner login karein aur **WhatsApp** menu kholein.
2. Neeche Settings mein **Provider = WhatsApp panel** chunein, Save karein.
3. **Panel login** box mein panel ka email aur password daalein, phir **Check and save**.
   - Hara sandesh "Login works… N approved template(s)" aaye to theek hai.
   - Laal error aaye to email ya password galat hai; kuch save nahi hota.
4. **Load approved templates** dabayein.
5. Har message ki **English** row mein template chunein, `{{1}}`, `{{2}}` ke liye upar likhi values chunein, phir **Save**.
   - Preview mein dikhega ki message kaisa banega.
   - Values ki ginti template se mel na khaye to save nahi hoga.
6. Har jude template par **Send test** se apne number par test bhejein. Checkbox lagana padta hai, kyunki asli message jaata hai aur paisa lag sakta hai.
7. Worker chalu hona chahiye (`npm run worker`).

---

## 5. Asli panel ka surakshit test (naya hospital banakar)

1. http://admin.localhost:3000 par `superadmin@clinicsetu.test` se login karein (pehli baar two-step setup hoga).
2. **Clients → New client** kholein:
   - Naam: jaise "My Hospital Test"
   - Slug: jaise `myhospital`
   - Type: **HOSPITAL**
   - Owner ka naam, email aur ek naya password
3. http://myhospital.localhost:3000 kholein, naye owner se login karein aur two-step set karein.
4. Section 4 ke hisaab se panel jodein.
5. Patients mein **apne aap ko** patient register karein, apne asli mobile number ke saath.
6. Apna appointment book karein. 1–2 minute mein phone par confirmation aana chahiye.
7. `/whatsapp` mein us message par SENT, panel reference aur kharcha dikhega.

Is hospital mein sirf aapke banaye patient hain, isliye kisi anjaan ko message nahi jaayega.

---

## 6. Hospital mein kaun kya kare, aur kaunsa message kab jaata hai

| Kaun | Kahan | Kya karta hai | Patient ko kya jaata hai |
|---|---|---|---|
| Reception | Patients | Registration mein **sahi mobile number** daalna | – |
| Reception | Appointments | Appointment book karna | Appointment book hua (turant) |
| Reception | Appointments | Appointment cancel karna | Cancel ki soochna |
| Worker (apne aap) | – | Har ghante | Appointment se 20–24 ghante pehle yaad |
| Doctor | OPD → patient | Parcha **sign** karna | Parcha taiyaar + link |
| Doctor | Parcha mein follow-up date | – | Us date se ek din pehle subah 9 baje yaad |
| Lab / Radiology | Lab | Report approve aur deliver karna | Report taiyaar + link |
| Billing | Billing | Bill **final** karna (OPD bill ya IPD discharge ka final bill) | Bill taiyaar + link |
| Doctor / Reception | Appointments | Video consultation shuru karna (sirf jab `.env` mein `VIDEO_PROVIDER` set ho) | Video link |
| Patient | `/app` | Mobile number daalna | Login code |
| Owner / Admin | WhatsApp | Setup, templates, campaign, Retry | – |

**Abhi WhatsApp par nahi jaata:** IPD admit, bed transfer aur discharge summary ka message (sirf final bill jaata hai), aur emergency ya OT ki soochna.

---

## 7. Patient ki anumati (consent) aur campaign

- Appointment, bill, report aur parcha ke message **zaroori** maane jaate hain aur bina marketing anumati ke jaate hain.
- Feedback aur campaign sirf unhe jaate hain jinki **marketing anumati "haan"** hai.
- Anumati kahan record karein: **Patient page → Consent** section, "Offers and review requests" ke saamne **Record yes**.
- Patient mana kare ya STOP bole, to wahi "Offers and review requests" ke saamne **Record no** dabayein. Yeh panel patient ka WhatsApp jawab app tak nahi bhejta, isliye WhatsApp par likha STOP apne aap darj nahi hota.

**Campaign chalana** (WhatsApp → Campaigns):
1. Load approved templates, naam, MARKETING template aur values bharein.
2. Kise bhejna hai chunein (sab, ya pichhle 3/6/12/24 mahine mein aaye), phir **Count patients**.
3. Save draft karein, phir draft page par apne number par test bhejein.
4. **Start campaign** dabayein; ginti dikhegi, kaaran likhkar pakka karein.
5. Har minute 100 numbers ka batch jaata hai. Har batch se pehle anumati dobara jaanchi jaati hai.

---

## 8. Roz ki dekhbhal (WhatsApp page)

| Dikhe | Matlab | Kya karein |
|---|---|---|
| Upar laal banner "balance too low" | Panel ka balance khatam | Panel recharge karein; ruke message apne aap jaayenge |
| Laal banner "inactive / plan expired" | Panel ka plan khatam | Panel provider se baat karein |
| Laal banner "login no longer works" | Panel ka password badla | Naya password daalkar Check and save |
| FAILED `TEMPLATE_NOT_MAPPED` | Us message ka template juda nahi | Section 4 mein jodein, phir Retry |
| FAILED `INVALID_NUMBER` | Patient ka number galat | Patient page par number theek karein |
| FAILED `SEND_UNCERTAIN` | Panel ne saaf jawab nahi diya; message shayad chala gaya | Pehle panel ki report dekhein. Nahi gaya ho to Retry dabakar kaaran likhein. Aankh band karke Retry na karein, warna do baar jaa sakta hai. |
| PENDING bahut der se | Worker band hai | `npm run worker` chalayein |
| Upar "is mahine N message, ₹X" | Mahine ka kharcha | – |

"Accepted / SENT" ka matlab hai ki panel ne message le liya. Patient tak pahuncha ya padha, yeh panel ki campaign report mein dekhein.
