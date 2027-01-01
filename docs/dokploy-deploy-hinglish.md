# Dokploy par deploy karna (Hinglish guide)

Is setup mein ek hi VPS par sab chalta hai: **website, worker aur PostgreSQL**. Files (reports, photos) bhi database mein hi rehti hain, isliye S3 ya alag storage nahi chahiye.

Files jo is kaam ke liye bani hain:

| File | Kaam |
|---|---|
| `docker-compose.dokploy.yml` | Dokploy isi ko chalata hai: `db`, `migrate`, `web`, `worker` |
| `.env.dokploy.example` | Environment tab mein kya bharna hai |
| `npm run platform:super-admin` | Live server par pehla Super Admin banana |

---

## 1. Kya chahiye

- **VPS:** Ubuntu 22.04 ya 24.04, kam se kam **4 GB RAM** (8 GB behtar). App ka build server par hi hota hai, aur build ke time RAM zyada lagti hai.
- **Domain:** jaise `clinicsetu.in`.
- GitHub repo (`kuldeeplohar/hospital`) ka access.

## 2. Dokploy install karna (VPS par, ek baar)

VPS mein SSH se login karke Dokploy ki official command chalaiye:

```bash
curl -sSL https://dokploy.com/install.sh | sh
```

Phir browser mein `http://<VPS-IP>:3000` kholiye aur Dokploy ka admin account banaiye.

## 3. Domain ki DNS setting

Domain ke DNS panel mein yeh **A record** VPS ke IP par lagaiye:

| Name | Kiske liye |
|---|---|
| `@` | Main website (`clinicsetu.in`) |
| `admin` | Super Admin (`admin.clinicsetu.in`) |
| `*` | Saari clinics (`lsc.clinicsetu.in`, `citycare.clinicsetu.in` ...) |

## 4. Dokploy mein app banana

1. **Projects → Create Project** (naam: `clinic-setu`).
2. Project ke andar **Create Service → Compose**.
3. **Provider:** GitHub. Pehli baar GitHub account jodna padega (Settings → Git). Repo `kuldeeplohar/hospital`, branch `main`.
4. **Compose Path:** `./docker-compose.dokploy.yml`
5. **Save**.

## 5. Environment tab bharna

1. Service mein **Environment** tab kholiye.
2. `.env.dokploy.example` ki poori list wahan paste kijiye.
3. Teen secret **apne computer par** banaiye aur output wahan daaliye (chat mein kabhi mat bhejiye):

```powershell
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
```
```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```
```powershell
node -e "console.log('v1:'+require('crypto').randomBytes(32).toString('base64'))"
```

Pehla output `POSTGRES_PASSWORD`, doosra `AUTH_SECRET`, teesra `ENCRYPTION_KEYS` mein daaliye.

4. `APP_URL` mein apna domain daaliye, jaise `https://clinicsetu.in`.
5. **Save**.

> `ENCRYPTION_KEYS` aur `POSTGRES_PASSWORD` kahin surakshit jagah (password manager) mein bhi likh lijiye. `ENCRYPTION_KEYS` kho gayi to clinics ke database nahi khulenge.

## 6. Pehla deploy

**Deploy** dabaiye. Pehli baar 5–15 minute lag sakte hain (image build hoti hai).

Logs mein yeh kram dikhna chahiye:
1. `db` healthy
2. `migrate`: "Control migrations applied ..." aur "Latest migration ... Failed: 0", phir woh band ho jaata hai. **Yeh band hona sahi hai**, woh har deploy par ek baar chalta hai.
3. `web` aur `worker` chalu ("worker started").

## 7. Domain jodna

Service → **Domains → Add Domain**:

| Host | Service | Container port | HTTPS |
|---|---|---|---|
| `clinicsetu.in` | `web` | `3000` | ON, Let's Encrypt |
| `admin.clinicsetu.in` | `web` | `3000` | ON, Let's Encrypt |

Domain jodne ke baad **dobara Deploy** kijiye (Compose mein domain badalne par redeploy zaroori hai).

**Har nayi clinic ke liye:** Super Admin mein clinic banane ke baad uska address (jaise `citycare.clinicsetu.in`) bhi isi tarah `web` / `3000` par jodiye aur redeploy kijiye.

> Saari clinics ke liye ek saath `*.clinicsetu.in` (wildcard) Dokploy ki docs mein likha hua tareeka nahi hai. Uske liye Traefik mein DNS challenge alag se set karna padta hai. Shuru mein har clinic ka domain alag jodna sabse aasaan aur pakka tareeka hai.

## 8. Pehla Super Admin banana

Production mein demo data nahi hota, isliye Super Admin khud banana hai:

1. Dokploy mein service → **Logs / Terminal** → `worker` container ka terminal kholiye.
2. Yeh chalaiye (apna email aur naam daaliye):

```bash
npm run platform:super-admin -- --email aapka@email.com --name "Aapka Naam"
```

3. Password poochha jaayega (type karte waqt dikhega nahi), do baar daaliye. Kam se kam 12 akshar.
4. Ab `https://admin.clinicsetu.in/login` par login kijiye. Pehli baar **two-step setup** (Authenticator app) maanga jaayega.

**Password bhool gaye? (ya ek hi command se banana/badalna ho)** VPS terminal mein yeh chalaiye. Is email ka Super Admin na ho to ban jaayega, ho to naya password lag jaayega aur purane saare login band ho jaayenge (two-step waisa hi rahega):

```bash
sudo docker exec -e SUPER_ADMIN_PASSWORD='NayaPassword@2027' -it hospital-hospital-w7dmkb-worker-1 npm run platform:super-admin -- --email aapka@email.com --name "Super Admin" --reset-password
```

Password single quotes mein rakhiye (12+ akshar). Baad mein `history -c` chalakar history saaf kar dijiye. `-e SUPER_ADMIN_PASSWORD=...` hata denge to password chhupa hua poochha jaayega.

## 9. Pehli clinic

Admin panel → **New client** → naam, slug (jaise `citycare`), type, owner ka email aur password. Phir step 7 ki tarah `citycare.clinicsetu.in` Dokploy mein jodiye aur redeploy kijiye. Owner `https://citycare.clinicsetu.in/login` par login karega.

## 10. Backup (sabse zaroori)

Sab kuch (patients, bills, files) **ek hi volume `pgdata`** mein hai.

- Dokploy ke **Volume Backups** sirf named volume ka backup lete hain. `pgdata` named volume hi hai, isliye wahan schedule bana sakte hain (backup kahin bahar bhejne ke liye destination chahiye).
- Ya VPS par roz raat yeh chalaiye (container ka naam `docker ps` mein `db` wala dekhiye):

```bash
docker exec <db-container-naam> pg_dumpall -U setu | gzip > /root/backup-$(date +%F).sql.gz
```

Backup file **server se bahar** bhi rakhiye (Google Drive, apna computer). Mahine mein ek baar restore karke dekhiye.

## 11. Update kaise karein

Code GitHub par push kijiye → Dokploy mein **Deploy** dabaiye (ya Auto Deploy chalu kijiye). `migrate` khud har clinic ka database naye version par le aata hai.

## 12. Code becha hua client (apna alag server)

Wahi steps, bas Environment mein:

```env
APP_URL=https://www.citycare.in
SINGLE_TENANT=true
SINGLE_TENANT_SLUG=
```

Domain sirf `www.citycare.in` jodiye. Is mode mein Super Admin bhi usi address par login karke `/admin` kholta hai.

## 13. Dikkat aaye to

| Dikkat | Kya dekhein |
|---|---|
| Deploy fail, "Set POSTGRES_PASSWORD / APP_URL / AUTH_SECRET / ENCRYPTION_KEYS in the Environment tab" | Environment tab mein woh line nahi hai ya khaali hai. Format `NAAM=value`, bina space aur quotes |
| `migrate` fail | Uske logs. Aksar `ENCRYPTION_KEYS` ya `AUTH_SECRET` ka format galat hota hai |
| Build beech mein ruk gaya / "killed" | RAM kam hai. 8 GB VPS lijiye ya swap jodiye |
| Domain par "404 page not found" (Traefik) | Domain jodne ke baad redeploy nahi kiya, ya DNS abhi faila nahi |
| Clinic address par "Clinic not found" | Super Admin mein us slug ki clinic bani hai? Domain sahi slug par hai? |
| Log mein "APP_URL: expected string, received undefined" | Purani compose file chal rahi hai. GitHub par latest code push hai? Phir dobara Deploy kijiye |
