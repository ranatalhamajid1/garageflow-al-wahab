# GarageFlow Production Deployment Guide (Phase 13)

GarageFlow is a single-node stateful web application consisting of a React 19 SPA (`dist/client`), an Express 5 REST API (`dist/server`), and a persistent SQLite database (`node:sqlite` in WAL mode) with background scheduled automation and daily backup tasks.

---

## 1. Hosting Architecture Requirements

### Why Netlify Alone Is Not Suitable
Static/serverless Jamstack hosts like **Netlify alone** are stateless and ephemeral: their serverless functions do not provide persistent local POSIX disk storage for WAL-mode SQLite, cannot maintain long-running `setInterval` background schedulers, and run on short request timeouts.

### Recommended Node.js Architecture (No Paid Vendor Lock-In)
Deploy GarageFlow on any host supporting a **long-lived Node.js process attached to persistent disk storage**, such as:
- **Self-hosted Windows 11 / Ubuntu Linux Server** at the workshop or local cloud VPS running Node.js behind **Caddy** or **Nginx** for automatic HTTPS/TLS termination (`systemd` or Windows Service / PM2).
- **Single-instance PaaS with persistent disk volume** (any container or Node runtime platform supporting a mounted persistent volume at `/data` and single-replica web process).

Keep **single-process concurrency (`1` instance)** so SQLite WAL writes and the automation/backup scheduler operate without multi-node disk contention.

---

## 2. System Requirements

- **Node.js:** `v22.13+` / `v24.x` (`v24.14.0` verified)
- **Storage:** Persistent SSD/disk volume mounted for `DATABASE_PATH` and `BACKUP_DIR` (minimum 2 GB free space recommended for DB, WAL journal, and daily SQLite snapshots)
- **HTTPS / TLS:** Mandatory in production (`COOKIE_SECURE=true` by default when `NODE_ENV=production`)

---

## 3. Build & Startup Commands

```powershell
# 1. Install production + build dependencies cleanly
npm ci

# 2. Build frontend (dist/client) and TypeScript server (dist/server)
npm run build

# 3. Apply database schema migrations before starting
npm run db:migrate

# 4. Start production server (serves API + dist/client SPA + scheduler)
npm start
```

> Do **not** run `npm run db:seed` or `npm run db:reset-demo` on a production workshop database. With `NODE_ENV=production`, demo seeding, demo accounts, and demo resets are strictly disabled, and visiting the site for the first time launches the **First-Run Real Workshop Onboarding Wizard (`/setup`)**.

---

## 4. Environment Variable Configuration

Create `.env` on the host from [`.env.example`](../.env.example):

```env
NODE_ENV=production
PORT=4000
APP_URL=https://workshop.yourdomain.pk
ALLOWED_ORIGINS=https://workshop.yourdomain.pk

# Persistent volume paths (never inside ephemeral temp directories)
DATABASE_PATH=/var/lib/garageflow/garageflow.db
BACKUP_DIR=/var/lib/garageflow/backups

SESSION_COOKIE_NAME=gf_session
SESSION_TTL_HOURS=168
COOKIE_SECURE=true

AUTOMATION_INTERVAL_MS=300000
BACKUP_CHECK_INTERVAL_MS=900000
TIMEZONE=Asia/Karachi

# Optional SMTP (leave blank if email alerts are not needed)
SMTP_HOST=
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASS=
SMTP_FROM=GarageFlow <noreply@yourdomain.pk>
```

---

## 5. Reverse Proxy & HTTPS Example (Caddy / Nginx)

Express sets `app.set('trust proxy', 1)` so `Secure` cookies and `express-rate-limit` client IP detection work accurately behind a reverse proxy. Forward `Host`, `X-Real-IP`, `X-Forwarded-For`, and `X-Forwarded-Proto`:

```nginx
server {
    listen 443 ssl http2;
    server_name workshop.yourdomain.pk;

    # TLS certs managed by Certbot / host
    location / {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        client_max_body_size 2m;
    }
}
```

---

## 6. Verification & Health Checks

After starting the production server:

1. **Liveness Probe:** `GET /api/health` -> HTTP `200`
   ```json
   {"status":"ok","service":"garageflow","timestamp":"..."}
   ```
2. **Readiness Probe:** `GET /api/ready` -> HTTP `200`
   ```json
   {"status":"ready","database":"ok","schemaVersion":"002","migrationsPending":0}
   ```
3. **First-Run Onboarding Check:** Open `https://workshop.yourdomain.pk/` — confirm it redirects to `/setup`, create the real workshop profile and owner account, then confirm `/api/public/workshop` reflects the real workshop details and `/login` shows no demo credential block.
4. **Backup Check:** Sign in as Owner -> **Settings → Database Backup & Recovery** -> click **Create Backup Now** and **Validate**, then download a test copy off-site.

---

## 7. Upgrade & Rollback Procedure

1. Before upgrading application code, create a manual backup in **Settings → Backup & Recovery** and download a copy off-site.
2. Stop the running process cleanly with `SIGTERM` (`systemctl stop garageflow`). GarageFlow's graceful shutdown handler pauses the scheduler, awaits active HTTP requests, checkpoints the SQLite WAL (`PRAGMA wal_checkpoint(TRUNCATE)`), and closes the database safely.
3. Deploy the new release (`git pull` / artifact unpack -> `npm ci` -> `npm run build` -> `npm run db:migrate`).
4. Start the service and check `GET /api/ready` returns `200`.
5. **Rollback:** If a release fails after startup, stop the service, restore the prior build artifacts, restore the pre-upgrade `.db` backup if schema migrations changed (see [`BACKUP_RECOVERY.md`](BACKUP_RECOVERY.md)), start the service, and verify `GET /api/ready`.
