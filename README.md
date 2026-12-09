# 👑 KING Download Manager — Cloud Vault Edition

A download manager with a glass UI and a real backend:

- **Sign in** with an email + password.
- **Paste a file link** — APK, ZIP, MP4, PDF, anything.
- The manager downloads it with live progress, speed and ETA.
- The finished file is **saved to your cloud vault** on **Backblaze B2 (10 GB)** or **Tigris (5 GB)**.
- The same file is **handed straight to Chrome** as a normal browser download.
- Users, sessions, file metadata, storage usage and download stats live in **Upstash Redis**.
- The whole thing deploys to **Render**.

![flow](https://img.shields.io/badge/flow-link%20→%20download%20→%20B2%2FTigris%20→%20Chrome-7c5cff)
![runtime](https://img.shields.io/badge/runtime-Node%20%2B%20Express-34e0a1)
![cloud](https://img.shields.io/badge/cloud-Backblaze%20B2%20%2B%20Tigris-22d3ee)

---

## What is in the box

| File / folder | Purpose |
| --- | --- |
| `public/index.html` | Main glass download-manager app |
| `public/login.html` | Sign-in / create-account page |
| `public/assets/css/` | Glass UI + login styles |
| `public/assets/js/` | Download engine, cloud API client, login logic |
| `server.js` | Express app, security headers, page protection, static files |
| `server/config.js` | Environment loading and provider/quotas configuration |
| `server/db.js` | Upstash Redis REST client + local JSON fallback |
| `server/auth.js` | Password hashing, sessions, cookies, rate limits |
| `server/storage.js` | B2 / Tigris S3 clients, quotas, upload/download/delete |
| `server/api.js` | Auth, files, cloud storage, upload, download, delete, stats API |
| `scripts/smoke-test.js` | End-to-end backend test |
| `render.yaml` | Render blueprint |
| `.env.example` | Every environment variable you need |

---

## The flow

```
Browser                         Render (Node/Express)                     Cloud
───────                         ─────────────────────                     ─────
login / register  ──────────▶  Upstash Redis (users + sessions)
paste link
download file (browser)  ───▶  download progress, speed, ETA
finished file (Blob)
  ├─ POST /api/cloud/upload ─▶ quota check ───────────────▶ Backblaze B2 (10 GB)
  │                            streamed via S3 API           or Tigris (5 GB)
  ├─ metadata saved ─────────▶ Upstash Redis
  └─ auto Chrome hand-off
cloud tab
  └─ GET /api/cloud/files/:id/download ─▶ 302 presigned URL ─▶ B2 / Tigris
```

The backend never buffers the whole file in memory. Uploads are streamed into
S3 with `@aws-sdk/lib-storage`; downloads use a short-lived presigned URL (or a
streamed local file in development). That means **bucket CORS is not required**.

---

## Features

### Download manager
- Paste any direct link or use the sample buttons.
- Queue with **2 active downloads** at a time.
- Live progress bar, received/total size, speed, ETA.
- Works with every common file type: APK/APKS/XAPK, ZIP/RAR/7Z/TAR/GZ/BZ2/XZ,
  ISO/IMG/DMG, Microsoft Word/Excel/PowerPoint (DOCX/XLSX/PPTX and legacy
  formats), PDF, EPUB/MOBI, video, audio, images, fonts, code and databases.
- Keeps the real extension: the filename comes from `Content-Disposition`, the
  `Content-Type`, the redirected URL, or the file's magic bytes. A `.bin` name
  is repaired to `.mp4`, `.apk`, `.docx`, `.zip` and so on — never left wrong.
- Pause / resume, retry, cancel, clear finished.
- Auto-save to cloud and auto-Chrome toggles, remembered locally.
- Sparkline of the last 7 days, total downloads, today count, cloud-file count.
- When a host blocks browser CORS, the app clearly switches to a labelled
  **demo** file so the complete flow still works.

### Real cloud vault
- **Backblaze B2** — 10 GB default quota.
- **Tigris** — 5 GB default quota.
- **Auto mode** fills B2 first, then Tigris. You can also pick a provider
  explicitly in the cloud toolbar.
- Per-provider usage meters and a combined storage bar.
- Server-side quota reservation is atomic, so two uploads cannot both take the
  last free bytes.
- Search, sort, download again, or delete files from the cloud.
- Files are private per account: a user can only list, download or delete their
  own files.
- An optional local-disk provider is used for development when no S3 provider
  is configured. It is **not** persistent on Render.

### Accounts
- Email + password sign-in and registration.
- Passwords hashed with **scrypt** (random salt per user).
- Random session tokens; the token is hashed before being stored in Redis.
- Cookie is `HttpOnly`, `SameSite=Lax`, and `Secure` in production.
- Sign-in and sign-up rate limits (in-memory, per IP).
- Pages are protected server-side: signed-out visits to `/` redirect to
  `/login.html`; signed-in visits to `/login.html` redirect to `/`.

### Storage in Upstash
| Key | Contents |
| --- | --- |
| `user:<email>` | Account record (email, salt, password hash, created time) |
| `sess:<sha256(token)>` | Session record with TTL |
| `files:<userId>` | Hash of `fileId → file metadata JSON` |
| `usage:<provider>` | Bytes currently reserved on `b2`, `tigris` or `local` |
| `stats:<userId>` | Hash with `total` and `d:<YYYY-MM-DD>` counters |

If `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` are missing, the
backend falls back to `.data/db.json` and a warning is printed. That fallback is
for local development only; it is erased when a Render service restarts or
redeploys.

---

## Quick start (local)

Requirements: **Node.js 20+**.

```bash
cd king-download-manager
npm install
cp .env.example .env
# edit .env (or leave it empty to use the local fallbacks)
npm start
```

Open <http://localhost:3000>. You will be redirected to `/login.html`.

With an empty `.env`:

- database → `.data/db.json`
- cloud → `.data/cloud`
- the UI shows **Local dev storage** and **Local dev database**

That is enough to test the entire flow locally. To use real cloud storage, fill
in the provider values below and restart.

### Run the backend test

```bash
npm run smoke
```

It starts a throwaway server with a temporary `DATA_DIR`, then checks:
page protection, register/login, session, upload, list, byte-for-byte download,
cross-account isolation, stats, delete and logout. It never touches your real
Upstash database or buckets.

---

## Environment variables

Copy `.env.example` to `.env`. The file is read automatically by
`server/config.js`; existing environment variables win over `.env`.

### Server

| Variable | Default | Notes |
| --- | --- | --- |
| `PORT` | `3000` | Render sets this automatically |
| `NODE_ENV` | — | Set to `production` on Render (adds `Secure` cookies + HSTS) |
| `APP_ORIGIN` | `RENDER_EXTERNAL_URL` | Public URL, used for origin checks |
| `SESSION_TTL_SECONDS` | `604800` (7 days) | Session lifetime |
| `MAX_UPLOAD_BYTES` | `2147483648` (2 GB) | Per-file hard limit |
| `LOCAL_QUOTA_BYTES` | `16106127360` (15 GB) | Quota for the local dev provider |
| `TRUST_PROXY` | `1` | Set `0` only if no proxy sits in front |
| `LOGIN_MAX_ATTEMPTS` | `12` per 10 min | Sign-in rate limit |
| `REGISTER_MAX_ATTEMPTS` | `8` per hour | Sign-up rate limit |
| `S3_PART_SIZE` | `8388608` | Multipart part size |
| `S3_QUEUE_SIZE` | `3` | Concurrent multipart parts |

### Upstash Redis

Create a free database at <https://console.upstash.com/> → **REST API**.

| Variable | Example |
| --- | --- |
| `UPSTASH_REDIS_REST_URL` | `https://xxx.upstash.io` |
| `UPSTASH_REDIS_REST_TOKEN` | long token |

Both must be set for Upstash mode. Otherwise the local JSON fallback is used.

### Backblaze B2 (10 GB default)

1. Create a bucket at <https://secure.backblaze.com/b2_buckets.htm>.
2. Create an **Application Key** with read/write access to that bucket.
3. Find the S3 endpoint for the bucket's region, for example
   `https://s3.us-west-004.backblazeb2.com`.

```dotenv
B2_KEY_ID=...
B2_APP_KEY=...
B2_BUCKET=your-bucket-name
B2_ENDPOINT=https://s3.us-west-004.backblazeb2.com
B2_REGION=us-west-004
B2_QUOTA_BYTES=10737418240
```

If `B2_REGION` is blank, it is read from the endpoint.

### Tigris (5 GB default)

1. Create a bucket at <https://console.tigris.dev/>.
2. Create an access key.
3. Copy the bucket name and key pair.

```dotenv
TIGRIS_ACCESS_KEY_ID=...
TIGRIS_SECRET_ACCESS_KEY=...
TIGRIS_BUCKET=your-bucket-name
TIGRIS_ENDPOINT=https://t3.storage.dev
TIGRIS_REGION=auto
TIGRIS_FORCE_PATH_STYLE=true
TIGRIS_QUOTA_BYTES=5368709120
```

`TIGRIS_FORCE_PATH_STYLE` is usually fine as `true`; set it to `false` if your
Tigris setup requires virtual-hosted-style requests.

> **Quotas are shared by the whole deployment**, not per user. The 10 GB and
> 5 GB values represent how much of each provider bucket this app is allowed to
> fill. Raise `B2_QUOTA_BYTES` / `TIGRIS_QUOTA_BYTES` if your plan has more
> space.

---

## Deploy to Render

### Option A — Blueprint (`render.yaml`)

1. Push this folder to a GitHub/GitLab repository.
2. In Render, choose **New → Blueprint** and select the repository.
3. Render reads `render.yaml` and creates a free Node web service.
4. Fill in the `sync: false` values in the Render dashboard:
   - `UPSTASH_REDIS_REST_URL`
   - `UPSTASH_REDIS_REST_TOKEN`
   - `B2_KEY_ID`, `B2_APP_KEY`, `B2_BUCKET`, `B2_ENDPOINT`, `B2_REGION`
   - `TIGRIS_ACCESS_KEY_ID`, `TIGRIS_SECRET_ACCESS_KEY`, `TIGRIS_BUCKET`
   - `APP_ORIGIN` (optional; `RENDER_EXTERNAL_URL` works too)
5. Deploy. Health check: `/healthz`.

### Option B — Manual web service

- **Environment**: Node
- **Build command**: `npm install`
- **Start command**: `node server.js`
- **Health check path**: `/healthz`
- Add the same environment variables in **Environment**.

Render sets `PORT` automatically. The free plan sleeps after inactivity, and its
disk is ephemeral — which is exactly why Upstash and B2/Tigris hold the data.

### After the first deploy

1. Open the service URL.
2. Create an account.
3. Upload a file or add a download.
4. Check **Settings → Storage** on B2/Tigris and the `/healthz` response:
   `{"ok":true,"database":"upstash","storage":{"b2":true,"tigris":true}}`.

---

## API overview

All `/api/*` routes except `/api/status` require a session cookie.

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/healthz` | Health check |
| `GET` | `/api/status` | Public database + provider status |
| `POST` | `/api/auth/register` | Create account + session |
| `POST` | `/api/auth/login` | Sign in |
| `POST` | `/api/auth/logout` | Destroy session |
| `GET` | `/api/auth/me` | Current user |
| `GET` | `/api/stats` | Download totals + daily history |
| `POST` | `/api/stats/increment` | Increment total and today's count |
| `GET` | `/api/cloud/storage` | Provider list, quotas and usage |
| `GET` | `/api/cloud/files` | List the signed-in user's files |
| `POST` | `/api/cloud/upload` | Stream raw body to B2/Tigris/local |
| `GET` | `/api/cloud/files/:id/download` | Presigned redirect or streamed file |
| `DELETE` | `/api/cloud/files/:id` | Delete file + release quota |

### Upload headers

```
POST /api/cloud/upload
Content-Type: application/octet-stream
Content-Length: <bytes>
X-File-Name: <encodeURIComponent(name)>
X-File-Type: <mime type>
X-Cloud-Provider: auto | b2 | tigris | local
```

`Content-Length` is required. The body is the raw file bytes. The server
reserves quota atomically before reading the body and releases it if the upload
fails.

---

## Project structure

```
king-download-manager/
├── public/
│   ├── index.html
│   ├── login.html
│   └── assets/
│       ├── css/style.css
│       ├── css/login.css
│       ├── js/app.js
│       └── js/login.js
├── server/
│   ├── api.js
│   ├── auth.js
│   ├── config.js
│   ├── db.js
│   └── storage.js
├── scripts/smoke-test.js
├── server.js
├── render.yaml
├── .env.example
├── package.json
└── README.md
```

---

## Honest limits

1. **Direct file links only.** A landing page such as a Play Store or MediaFire
   page is not a file. Paste the final `https://…/file.apk` URL.
2. **CORS still exists in the browser.** The browser downloads the file before
   uploading it to the vault. If a host forbids cross-origin browser requests,
   the app clearly switches to a demo file. The cloud upload and Chrome hand-off
   still work.
3. **Chrome may block multiple automatic downloads.** Allow downloads for the
   site if Chrome asks; the manual **Download** buttons always work.
4. **The local fallbacks are not production storage.** `.data/` is erased on
   Render restarts. Use Upstash + B2/Tigris for anything you want to keep.
5. **No password reset or email verification** in this version. Accounts are
   per-email and created directly.
6. **Quotas are deployment-wide**, not per account. Add per-user limits in
   `server/storage.js` if you need them.

---

## Paano gamitin (Tagalog)

1. Buksan ang site at mag-**Create account**.
2. I-paste ang direct link ng kahit anong file (APK, ZIP/RAR/7Z, Word/Excel/
   PowerPoint, PDF, video, audio, larawan, at iba pa), tapos **Add download**.
3. Panoorin ang progress. Kapag natapos, awtomatikong naka-save sa
   **Backblaze B2** (10 GB) o **Tigris** (5 GB) at mag-o-open sa Chrome.
4. Sa **Cloud** tab, puwede mong i-download ulit, i-search, i-sort, o i-delete
   ang file.
5. Kapag nag-prompt ang Chrome na payagan ang maraming downloads, piliin ang
   **Allow**.

---

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `Database: local JSON fallback` | Set both Upstash variables and restart |
| `Cloud storage: None` | Check B2/Tigris keys, bucket and endpoint |
| Upload says “Cloud is full” | Delete a cloud file or raise the provider quota |
| Redirected to `/login.html` in a loop | Cookies are blocked, or `APP_ORIGIN` / proxy HTTPS is wrong |
| `411 Upload size is required` | Send a `Content-Length` header |
| Downloads switch to `demo` | The host blocks CORS; use a direct link or a CORS-friendly host |
| Render sleeps | Expected on the free plan; the next request wakes it |
| Data disappears after redeploy | `.data/` is ephemeral — use Upstash + B2/Tigris |

---

Made for the KING glass UI. Download it, keep it, hand it to Chrome.
