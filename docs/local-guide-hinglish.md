# Clinic Setu — Localhost par poori guide (Hinglish)

Yeh guide batati hai ki system apne computer par kaise chalayein, kahan login karein, aur har role kya kaam kaise kare.
Sab data **banaya hua (demo)** hai. Koi asli patient nahi hai.

---

## 1. System chalana aur band karna

Teen cheezein chalni chahiye. Har ek ko **alag PowerShell window** mein, isi kram mein chalaiye (folder `D:\hospital`):

| # | Kya | Command | Kab taiyaar |
|---|---|---|---|
| 1 | Database | `npm run db:local` | Port 5433 khul jaaye (5–10 second) |
| 2 | Website | `npm run dev` | "Ready" likha aaye |
| 3 | Worker (WhatsApp, reminder, roz ke charge) | `npm run worker` | "worker started" likha aaye |

- Worker ko database ke **baad** chalaiye. Pehle chalaya to "database system is starting up" bolkar band ho jaata hai. Tab bas dobara chalaiye.
- Band karna ho to har window mein **Ctrl + C** dabaiye. Ulte kram mein band karein: worker, phir website, phir database.
- Sab theek hai ya nahi, yeh dekhne ke liye: http://demo-hospital.localhost:3000/api/health. Jawab `{"status":"ok"}` aana chahiye.
- Pehli baar koi page kholne par 10–30 second lag sakte hain, kyunki dev mode mein page pehli baar banta hai.

Browser: **Chrome ya Edge**. `*.localhost` wale address inmein bina kisi setting ke khulte hain.

### Kisi ko link bhejkar demo dikhana (Cloudflare, free)

Domain, S3 ya server ki zaroorat nahi. App laptop par chalti hai, Cloudflare sirf ek public `https://...trycloudflare.com` link deta hai.

**Ek baar (pehli baar):** `cloudflared` install kijiye, phir PowerShell band karke naya kholiye.

```powershell
winget install --id Cloudflare.cloudflared -e
```

**Jab bhi demo chalana ho:** `D:\hospital` folder mein sirf yeh ek command:

```powershell
npm run demo
```

- Yeh khud database, Cloudflare link, website aur worker chalata hai, aur link ki setting khud website ko de deta hai (koi file nahi badalti).
- 1–2 minute mein bada box aayega: **DEMO LINK**, login aur password. Wahi link clinic wale ko bhejiye.
- Doosri clinic dikhani ho: `npm run demo -- demo-small` (ya `demo-large`).
- Window **khuli rakhiye**. Laptop sleep ya band hua to link band.
- Demo khatam: usi window mein **Ctrl + C**. Sab band ho jaata hai aur link kaam karna band kar deta hai.
- Har baar link **naya** hota hai.
- Super Admin (`/admin`) is link par nahi khulta; use laptop par `admin.localhost:3000` par dikhaiye.
- Pehle se `npm run dev` chal raha ho to use band kijiye, warna "Port 3000 is already in use" aayega.

---

## 2. Address aur login

**Password (sab demo accounts ka):** `Setu-Demo-2026!` (sirf local demo ke liye)

| Kaun | Login page | Email |
|---|---|---|
| Super Admin | http://admin.localhost:3000/login | `superadmin@clinicsetu.test` |
| Ganga Care Hospital (HOSPITAL) | http://demo-hospital.localhost:3000/login | `<role>@demo-hospital.test` |
| Sunrise Multispeciality (LARGE_CLINIC) | http://demo-large.localhost:3000/login | `<role>@demo-large.test` |
| Sharma Family Clinic (SMALL_CLINIC) | http://demo-small.localhost:3000/login | `<role>@demo-small.test` |

`<role>` ki jagah inmein se koi likhiye: `owner`, `admin`, `doctor`, `reception`, `nurse`, `lab`, `pharmacy`, `accounts`.
Jaise: `reception@demo-hospital.test`

**Two-step:** Owner, Admin aur Super Admin ko pehli login par two-step set karna padta hai.
1. Phone mein **Google Authenticator** install kijiye.
2. App ke **andar se** QR scan kijiye. Phone ka normal camera ise nahi padhega.
3. App mein dikhne wala 6 ankon ka code daaliye.
4. Backup codes sambhal kar rakhiye.

Doctor, Reception, Nurse, Lab, Pharmacy aur Accounts ko two-step nahi chahiye. Jaldi dekhna ho to inhi se login kijiye.

**15 minute** kuch na karne par screen lock ho jaati hai. Tab dobara login kijiye.

### Kaunsi clinic mein kya milega
| Module | Small | Large | Hospital |
|---|---|---|---|
| Reception, Appointment, OPD, Parcha, Billing, WhatsApp, Website, Reports | ✅ | ✅ | ✅ |
| Pharmacy, Lab, Radiology, Staff & HR, Accounts, Leads | ❌ | ✅ | ✅ |
| IPD & beds, Nursing, Emergency & ICU, OT, Insurance/TPA, Store | ❌ | ❌ | ✅ |

❌ wala module bhi chalu ho sakta hai: Super Admin us client ke page par jaakar module on kar sakta hai.

**Seekhne ke liye Ganga Care Hospital (`demo-hospital`) sabse achha hai.** Usme sab kuch hai.

---

## 3. Super Admin: naya hospital ya clinic banana

1. `superadmin@clinicsetu.test` se login kijiye → http://admin.localhost:3000/admin
2. **New client** dabaiye. Naam, chhota address (slug, jaise `city-care`), type (Small / Large / Hospital), aur owner ka naam, email aur password bhariye.
3. Save karte hi us client ka **apna alag database** ban jaata hai, aur woh `city-care.localhost:3000` par khulne lagta hai.
4. Client ke page se aap use band ya chalu kar sakte hain, modules on/off kar sakte hain, aur renewal date set kar sakte hain.
5. **Platform audit** mein dikhta hai ki Super Admin ne kya-kya kiya.

---

## 4. Owner / Admin: pehle din ki setting

Login: `owner@demo-hospital.test`. Menu mein **Settings** kholiye. Demo mein zyadatar cheezein pehle se bhari hain. Asli clinic mein yeh kram rakhiye:

1. **Settings** (main): clinic ka naam, address, GSTIN, bill ka number format.
2. **Branches**: ek se zyada shakha ho to.
3. **Staff accounts**: har staff ko email, password aur role dijiye. Kisi ko hatana ho to account band kijiye (delete nahi hota).
4. **Roles**: kis role ko kya permission hai, yeh badaliye, ya naya role banaiye.
5. **Doctors & schedule** (menu): doctor ke din, samay, slot ki lambai aur fees.
6. **Settings → Billing**: services ke charge aur tax rate. Tax ki koi dar code mein pakki nahi hai, sab yahin se aati hai.
7. **Settings → Clinical**: vitals ki warning range (clinic ke doctor ki manzoori se).
8. **Settings → Website**: website ka heading, jaankari, services, aur online booking chalu/band.
9. **Settings → Displays**: TV ke liye token screen ka link.
10. **WhatsApp** (menu): provider aur templates (alag guide: `docs/hospital-whatsapp-guide.md`).
11. **Settings → Privacy**: support team ko kitne ghante ka access dena hai, aur patient ke data export, sudhar ya hatane ki maang.
12. **Settings → Audit log**: kisne, kab, kya badla.

---

## 5. OPD: ek patient ka poora safar (yeh pehle try kijiye)

### Step 1 — Reception (`reception@demo-hospital.test`)
1. Menu → **Reception**.
2. Search box mein naam, UHID ya mobile likhiye (`/` dabane se search khulta hai). ↑ ↓ se chuniye aur **Enter** dabaiye.
3. Naya patient ho to **Alt + N** dabaiye. Naam aur mobile bhariye (mobile na ho to kaaran likhiye, bachche ke liye abhibhavak ka naam).
4. Doctor chuniye → **Create token**. Gambhir patient ho to **Emergency** chuniye, uska token sabse aage aata hai.
5. **Billing** par jaiye. Consultation fee pehle se judi hoti hai. **Finalise bill** → **Take payment** (Cash / UPI / Card). UPI ya card par UTR number zaroor daaliye.

**Appointment pehle se book karna ho:** Menu → **Appointments** → book kijiye. Patient aaye to **Check-in** dabaiye, token ban jaayega.

### Step 2 — OPD queue
Menu → **OPD queue**: **Call → Start → Done**. **Record vitals** se BP, weight, sugar waghaira bhariye.
TV par token dikhana ho to **Settings → Displays** ka link TV ke browser mein kholiye.

### Step 3 — Doctor (`doctor@demo-hospital.test`)
1. Menu → **Consultation** → **My queue** se patient chuniye.
2. Upar **laal patti mein allergy** dikhti hai. Baayein taraf purane parche aur vitals hain.
3. Complaints, examination, diagnosis, medicines (dose, frequency, days), lab tests, advice aur follow-up date bhariye. Sab apne aap save hota rehta hai.
4. Baar-baar likhi jaane wali dawaon ke liye **Templates**.
5. **Sign prescription** dabaiye. Allergy se takraav, ek hi dawa do baar, ya bahut lambe din hon to system warning dikhakar kaaran maangta hai.
6. Sign ke baad parcha badla nahi ja sakta. Galti ho to **Amend (new version)** dabakar kaaran likhiye.
7. **PDF / Print**. Patient ko WhatsApp par link jaata hai, jo janm-tithi daalne par hi khulta hai.
8. **Issue certificate**: fitness ya medical leave.

Yeh system koi bimari, dawa ya dose **suggest nahi karta**. Sab doctor ka faisla hota hai.

### Step 4 — Pharmacy (`pharmacy@demo-hospital.test`)
Menu → **Pharmacy** → **Sell**. Patient ka parcha chuniye, dawa ke batch chuniye (jiski expiry sabse paas ho, woh pehle aata hai), aur bill/payment kijiye.
- **Purchase (goods received)**: supplier se maal aane par batch, expiry, cost aur sale price ke saath stock jodiye.
- **Stock**: low stock aur 30 din mein expire hone wali dawaiyan. Gintee ka farak ho to **Adjust**.

### Step 5 — Lab (`lab@demo-hospital.test`)
Menu → **Laboratory**: order → **Collect sample** (barcode) → result bhariye → **Approve report** → **Send to patient**.
- Range se bahut bahar wala result (**Critical**) laal dikhta hai, aur use **Acknowledge critical** karna zaroori hai.
- **Radiology** mein study, files aur report isi tarah.

### Step 6 — Din ke ant mein
**Billing → Cash closing**: gina hua cash daaliye. Farak ho to kaaran likhiye. Ek counter din mein ek hi baar band hota hai.

---

## 6. Hospital ke extra module (sirf `demo-hospital`)

### Emergency & ICU
1. **New emergency patient**: naam na pata ho to andaazan umar aur pehchaan ke nishaan likhkar **Register and treat**.
2. **Triage**: Red (turant), Orange, Yellow, Green, Blue.
3. Monitoring chart: pulse, BP, SpO2, GCS, intake/output.
4. Police case ho to **File MLC** (thana, police ko kab bataya, chotein).
5. **Close case**: discharged home / admitted / referred / left against advice / died.

### IPD & beds (bhartee)
1. **Bed board** par khaali (Free), bhare (Occupied) aur safai wale (Cleaning) bed dikhte hain.
2. **Admit**: patient, bed aur advance chuniye.
3. **Move to bed**: ward badalna.
4. Doctor **Medicine orders** deta hai (dawa aur samay).
5. Bed ka charge worker **roz apne aap** jodta hai (`ipd.daily-charges`).
6. **Discharge summary** bhariye (diagnosis, ilaaj, procedure, haalat, dawa, follow-up) → **Sign summary** → **Discharge**. Discharge par **final bill** apne aap banta hai.

### Nursing (`nurse@demo-hospital.test`)
- **Doses due now**: abhi deni wali dawaiyan. Har dose par **Given / Refused / Missed**. Yeh MAR (dawa dene ka record) hai.
- **Nursing note** aur **Shift handover**.

### Operation theatre
1. Pehle **Add theatre**.
2. **Book surgery**: procedure, surgeon, anaesthetist, samay, charge.
3. **Record consent** (kisne diya, rishta, gawah). Consent ke bina surgery shuru nahi hoti. Emergency mein kaaran likhkar shuru kar sakte hain, aur woh audit mein darj hota hai.
4. **Safety checklist** ke teen hisse: anaesthesia se pehle, chira lagane se pehle, aur OT chhodne se pehle.
5. **Start surgery → Finish surgery**, phir consumables aur **Operative note → Sign note**.

### Insurance / TPA
1. **Add insurer / TPA**, aur uske zaroori documents ki list.
2. Patient par **Add policy** (policy number, card ID, sum insured).
3. **Request pre-authorisation** → insurer ka jawab ya query darj kijiye.
4. Bill par **Who pays what**: insurer kitna dega, patient kitna.
5. **Create claim** → documents attach → **Submit claim** → **Record settlement** (received, TDS, UTR). Jo kami reh jaaye, woh patient se.

### Store & services
Equipment ki servicing ki tareekh, **Ambulance** (Send ambulance → Trip done), **Blood bank** (unit, crossmatch, issue), aur **Diet** (har bharti patient ki diet aur kitchen list).

---

## 7. Paisa, staff aur report

- **Dashboard** (Owner): aaj ke patient, collection, baaki rakam, aur kaun nahi aaya.
- **Reports**: din ke hisaab se collection, doctor ke hisaab se visit, naye/purane patient. **CSV** download karke Excel mein kholiye.
- **Accounts** (`accounts@demo-hospital.test`): income, kharche (**Add expense**), vendor payment, profit.
- **Staff & HR**: attendance (check in/out), **Prepare salary → Mark paid**, doctor commission.
- **Billing**: refund aur credit note, bade discount par kaaran, aur advance balance.
- **Leads**: enquiry → follow-up → Converted/Lost, aur treatment packages.

---

## 8. Patient ki taraf se

| Kya | Link | Kaise try karein |
|---|---|---|
| Hospital ki website | http://demo-hospital.localhost:3000/site | Doctors, services, samay aur address |
| Online booking | http://demo-hospital.localhost:3000/site/book | Doctor aur slot chuniye. Booking Appointments mein dikhegi |
| Patient App | http://demo-hospital.localhost:3000/app/login | Demo patient ka number daaliye → **Send code** |

**Patient App ka code demo mein kahan milega:** WhatsApp abhi **mock** (nakli) mode mein hai. Owner/Admin se **WhatsApp** page kholiye → **Test phone** mein wahi number daaliye. Code wahan dikh jayega.
Code tabhi jaata hai jab worker chal raha ho.

**Video consult:** iske liye `.env` mein `VIDEO_PROVIDER` set hona chahiye. Local mein yeh abhi khali hai, isliye video wala hissa chalu nahi hai.

---

## 9. WhatsApp (demo mein)

- Demo clinics mein WhatsApp **mock** mode mein hai. Koi asli message nahi jaata, sab **WhatsApp → Test phone** mein dikhta hai.
- Test phone mein patient ki tarah "hi" likhiye. Booking, dekhna, badalna aur cancel karna, sab chat se ho jaata hai.
- **Campaigns**: sirf un patients ko jaata hai jinhone "Offers and review requests" ke liye **haan** kaha ho.
- Jo message fail ho, woh laal dikhta hai. **Retry** dabaiye.
- Asli panel (Synqer) jodna ho to `docs/hospital-whatsapp-guide.md` padhiye. ⚠️ **Demo clinic par asli panel mat jodiye**, kyunki demo ke banaye hue number asal mein kisi ke ho sakte hain.

---

## 10. Pehli baar ke liye 30 minute ka abhyaas

1. `reception@demo-hospital.test`: naya patient (Alt+N) → token → bill → payment.
2. `doctor@demo-hospital.test`: usi patient ka parcha → ek lab test → **Sign**.
3. `lab@demo-hospital.test`: sample → result → approve.
4. `pharmacy@demo-hospital.test`: parche se dawa becho.
5. `owner@demo-hospital.test`: **WhatsApp → Test phone** mein us patient ke saare message dekho, phir **Dashboard** aur **Reports**.
6. `doctor@demo-hospital.test`: IPD mein patient **Admit** → `nurse@...` se dose **Given** → doctor se discharge summary **Sign** → **Discharge** → final bill dekho.
7. `owner@...`: **Settings → Audit log** mein upar ke saare kaam dikhne chahiye.

Har role ke liye **alag browser window (Incognito)** kholiye. Ek hi window mein ek waqt par ek hi login rehta hai.

---

## 11. Dikkat aaye to

| Dikkat | Kya karein |
|---|---|
| Page khulta hi nahi | Website wali window (`npm run dev`) chal rahi hai ya nahi, dekhiye |
| "Clinic not found" | Address galat hai. Clinic ke pages `demo-hospital.localhost` par hain, `admin.localhost` par nahi |
| Login nahi hota | Email mein clinic ka naam sahi hai? (`@demo-hospital.test`) Password: `Setu-Demo-2026!` |
| Two-step code galat bata raha hai | Phone ka time automatic par rakhiye |
| WhatsApp message "Queued" par atka hai | Worker (`npm run worker`) band hai. Use chalaiye |
| Worker "database system is starting up" bolkar band | Database ke 10 second baad worker dobara chalaiye |
| Screen par koi code dikhe (jaise `NO_TENANT`) | Wahi code support ko bataiye |

Kabhi bhi apna asli password kisi ko mat bataiye. Support team bhi password nahi maangti.
