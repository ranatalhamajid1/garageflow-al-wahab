# GarageFlow Pilot Readiness Report (Phase 17)

**Date:** 2026-12-13  
**Workspace:** `D:\garageflow`  
**Target:** Independent automobile & motorcycle repair workshop pilot deployment in Pakistan (`PKR`, `Asia/Karachi`)

---

## 1. What Was Inspected

- **Backend & Database:** `src/server/app.ts`, `src/server/index.ts`, `src/server/crypto.ts`, `src/server/errors.ts`, `src/server/db/driver.ts`, `src/server/db/migrator.ts`, `src/server/db/migrations/001_initial_schema.ts`, `src/server/db/seed.ts`, `src/server/middleware/{auth,validate}.ts`, all 13 repositories under `src/server/repositories/`, all route handlers under `src/server/routes/`, and the rule-based scheduler (`src/server/automation/{engine,scheduler,email}.ts`).
- **Frontend:** `src/client/App.tsx`, `src/client/main.tsx`, `src/client/lib/{api,auth,format}.ts`, `src/client/styles/app.css`, all components under `src/client/components/`, and all operational, public, and printable pages under `src/client/pages/`.
- **Runtime & Environment:** `package.json`, `.env.example`, `vite.config.ts`, `tsconfig*.json`, Node.js `v24.14.0` (`node:sqlite` SQLite `v3.51.2` with native `backup()`).

---

## 2. What Was Implemented

- **Security & Production Configuration Layer:** `src/server/config.ts`, `src/server/logger.ts` (structured JSON logs in production + credential/token redaction), and `src/server/middleware/security.ts` (double-submit `gf_csrf` cookie + `X-CSRF-Token` timing-safe check, `Origin`/CORS allowlist, maintenance write lock, 10-character complexity password policy, PNG/JPEG/WebP magic-byte logo validator).
- **Schema Migration `002_pilot_hardening`:** Extended `workshops` with logo data URL, operating hours, weekly holidays, slot duration, concurrent bay limits, job/invoice/estimate sequence counters, and onboarding status; added SHA-256 `approval_token_hash` index on `estimates`; added `backup_configs`, `backup_logs`, and `scheduler_locks`.
- **Native SQLite Backup & Recovery:** `src/server/backup/backupService.ts` + `src/server/routes/backupRoutes.ts` using `node:sqlite` online `backup()`, read-only SQLite integrity/schema checks, SHA-256 checksums, non-destructive retention advisory, owner download, and 9-step safe restore with mandatory pre-restore backup and automatic failure rollback.
- **First-Run Real Workshop Onboarding:** `src/server/routes/setupRoutes.ts` (`GET /api/setup/status`, `POST /api/setup/initialize`) and 4-step frontend wizard (`src/client/pages/SetupWizardPage.tsx`).
- **Health & Readiness Monitoring & Graceful Shutdown:** `GET /api/health` and `GET /api/ready` (`PRAGMA integrity_check` + migration verification + write-lock check) in `src/server/app.ts`; WAL checkpoint (`PRAGMA wal_checkpoint(TRUNCATE)`) on `SIGINT`/`SIGTERM` in `src/server/index.ts`.
- **Distributed Scheduler Locks:** `src/server/automation/locks.ts` + updated `src/server/automation/scheduler.ts` coordinating automation ticks, expired session purges, and daily scheduled backups without overlapping execution.
- **Pilot Operator Guide & Settings Enhancements:** `src/client/pages/HelpPage.tsx` (10 searchable role-filtered step-by-step operator guides with 3D flip cards) and expanded `src/client/pages/SettingsPage.tsx` (logo upload, hours/holidays, prefixes/sequences, password change, and Backup & Recovery manager).
- **60fps GPU-Composited Motion & Effects:** `src/client/styles/motion.css` & `src/client/components/MotionPrimitives.tsx` (liquid cursor reveal, particle assembly canvas header, tactile click momentum, 3D product flip cards, grain dissolve route reveal, colour-flood sweep, and brushstroke SVG rules) with `prefers-reduced-motion` and `@media print` fallbacks.
- **Documentation:** `docs/SECURITY_AUDIT.md`, `docs/BACKUP_RECOVERY.md`, `docs/DEPLOYMENT.md`, updated `.env.example`, and `README.md`.

---

## 3. Security Issues Discovered

1. State-changing cookie-authenticated API endpoints had no CSRF token or `Origin` defense.
2. Helmet CSP was disabled (`contentSecurityPolicy: false`) and no CORS allowlist was configured.
3. Production configuration did not block demo seeding, demo logins, active demo sessions, or `/api/settings/reset-demo`.
4. Public estimate approval tokens had no indexed SHA-256 hash column, missed `410` expiry rejection in `respondByToken`, allowed responding to `draft` estimates, and lacked rate limiting on `GET /api/public/estimates/:token`.
5. `GET /api/invoices*` was readable by `mechanic`, and `GET /api/settings/audit-logs` was readable by `service_advisor`.
6. Mechanic `PATCH /api/job-cards/:id` and `PATCH /api/vehicles/:id` allowed modifying non-technical fields (e.g., `assigned_mechanic_id`, vehicle ownership/plate), and cross-workshop IDs on foreign keys were not verified cleanly.
7. Last active workshop `owner` could be deactivated or demoted, potentially locking out administration.
8. CSV report export did not neutralize spreadsheet formula characters (`=`, `+`, `-`, `@`, `\t`, `\r`).
9. Public booking lacked honeypot validation, workshop operating-hour/holiday enforcement, capacity caps, and duplicate phone flood protection.

---

## 4. Security Issues Fixed

All 9 vulnerabilities above were fixed in code and covered by automated regression assertions in `tests/pilot-readiness.test.ts` and `tests/workflow.test.ts` (see [`SECURITY_AUDIT.md`](SECURITY_AUDIT.md) for the full 17-point audit and route matrix).

---

## 5. Outstanding Risks

- **TLS / HTTPS Termination:** In production, `COOKIE_SECURE` defaults to `true`; running behind an HTTPS reverse proxy (Nginx or Caddy) is mandatory so session cookies transmit cleanly over TLS.
- **Off-Host Backup Copies:** Automatic and manual backups reside on the host's persistent disk (`BACKUP_DIR`); operators should periodically download `.db` snapshots from Settings to off-host storage to protect against hardware disk failure.
- **Single-Instance Concurrency:** In-memory `express-rate-limit` counters and SQLite WAL require a single Node.js worker process (no horizontal clustering onto shared SQLite files).

---

## 6. Backup and Restore Test Results

- **Automated Real-File Tests (`tests/pilot-readiness.test.ts`):** Passed (`node:sqlite` online `backup()` on file-backed SQLite, read-only `PRAGMA integrity_check === 'ok'`, `PRAGMA foreign_key_check === 0`, download HTTP `200`, rejected wrong confirmation with `400 CONFIRMATION_REQUIRED`, restored cleanly with `{ confirmation: "RESTORE" }`, created mandatory `pre_restore` snapshot without deleting existing backups, rolled back post-backup database mutation cleanly, and rejected corrupted backup files with `400 BACKUP_INVALID`).
- **Live Server Scheduled + Manual UI Tests (`http://localhost:4000`):**
  - Startup catch-up created `garageflow-backup-20261213-122932-scheduled-5537.db` (`294912` bytes).
  - Settings → **Create Backup Now** returned `POST /api/backups` `201 Created` (`garageflow-backup-20261213-123456-manual-3740.db`).
  - Settings → **Validate** returned `POST /api/backups/.../validate` `200 OK` (`valid: true`, `integrityResult: "ok"`, `foreignKeyIssues: 0`).

---

## 7. Production Readiness Results

- **Static Build & Serve:** `npm run build` compiled `dist/client` and `dist/server` with exit code `0`.
- **Health & Readiness Probes:** Verified against running `npm start` instance on `http://localhost:4000`:
  - `GET /api/health` -> `200` `{"status":"ok","service":"garageflow","timestamp":"2026-12-13T12:29:46.706Z"}`
  - `GET /api/ready` -> `200` `{"status":"ready","database":"ok","schemaVersion":"002","migrationsPending":0}`
- **Production Lock Verification (`NODE_ENV=production` in `tests/pilot-readiness.test.ts`):**
  - `ensureDemoSeeded()` leaves fresh DB empty (`0` workshops).
  - Demo logins return `401`, active demo sessions return `401`, `POST /api/settings/reset-demo` returns `403 DEMO_DISABLED`, and `/api/setup/status` returns `demoModeEnabled: false`.

---

## 8. Test Results

Observed commands run after final edits (`task-810`, exit code `0` across all checks):

1. **`npm run db:reset-demo`:** Exit `0` (`Demo database reset complete (workshopId=6)`).
2. **`npm run build` (`tsc --noEmit && vite build && tsc -p tsconfig.server.json`):** Exit `0` (`3190 modules transformed`, clean client + server bundles).
3. **`npm test` (`vitest run`):** Exit `0` — **3 test files passed, 10/10 tests passed (`1.61s`):**
   - `tests/money-time.test.ts` (5/5 passed)
   - `tests/workflow.test.ts` (3/3 passed)
   - `tests/pilot-readiness.test.ts` (2/2 comprehensive multi-scenario suites passed)
4. **`npx astryx doctor --built dist/client`:** Exit `0` (`pass: 14, warn: 1 [Windows npm .bin cli-on-path], fail: 0`; `core-props` verified `3242` props, `button-actions` verified `104` files, `0` raw `<div>`/`<span>` tags in `src/client/components/*.tsx` or `src/client/pages/*.tsx`).
5. **5-Viewport Live Browser Audit (`1440x900`, `1280x800`, `768x1024`, `375x812`, `320x568`):**
   - **Errors:** `0` console errors, `0` CSP violations across all tested routes (`http://localhost:4000`).
   - **Horizontal Overflow (`scrollWidth <= innerWidth`):** `0px` page overflow across all 5 viewports and tested routes (`/`, `/appointments`, `/job-cards`, `/settings`, `/help`, `/book`, `/estimate/demo-approval-alto-2026`, `/print/invoice/12`).
   - **Interactive Verification:** Help & Guide search filter + 3D card `Flip for Steps`/`Front` verified; Settings Backup & Recovery live `Create Backup Now` + `Validate` verified; Appointments weekly/monthly calendars + horizontal table scrolling verified; Mobile navigation drawer & `44px` header/nav/CTA tap targets verified after mobile CSS polish.

---

## 9. Deployment Requirements

- Node.js `v22.13+` (`v24.14.0` verified)
- Single-process web host with persistent disk storage (`DATABASE_PATH` & `BACKUP_DIR`)
- Reverse-proxy HTTPS termination (`Nginx`, `Caddy`, or IIS) with `NODE_ENV=production`, `COOKIE_SECURE=true`, and `APP_URL`/`ALLOWED_ORIGINS` configured
- Pre-start `npm run build` and `npm run db:migrate`, followed by `npm start` and `/api/ready` monitoring

---

## 10. Known Limitations

- **Compact Inline Links on Mobile:** Primary CTA buttons, header buttons, Help CTA links, Settings download buttons, and mobile drawer nav items measure `44px` tall on `< 768px`, while compact inline row links (`Quote`, `Open`, `Deliver` in Overview `ListItem` slots and tabular job/customer text links) render at `20px–28px` visual height (Astryx `Button` supplies expanded touch hit-area geometry internally, and full row navigation remains accessible).
- **Single-Workshop Deployment:** Each installation manages one primary workshop (`getFirstWorkshop()` feeds `/book` and scheduler ticks). Multi-branch tenancy would require subdomain/slug routing per branch.
- **SMTP Optional:** Email alerts require valid `SMTP_*` credentials; WhatsApp messages remain click-to-chat (`wa.me`) links requiring manual confirmation by workshop staff.

---

## 11. Recommended Pilot Next Steps

1. Provision a persistent Linux/Windows host behind HTTPS (Caddy or Nginx) following [`DEPLOYMENT.md`](DEPLOYMENT.md).
2. Boot with an empty database (`NODE_ENV=production`, without running `db:seed`) and walk the pilot workshop owner through `/setup`.
3. Configure daily backup schedule (`02:00 PKT`), verify `/api/ready` returns `200`, and download an off-site weekly copy from Settings.
4. Train Service Advisors, Mechanics, and Cashiers using the in-app **Help & Guide (`/help`)** flip checklists.
