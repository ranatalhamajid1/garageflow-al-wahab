# GarageFlow — Al Wahab Workshop Edition

**Al Wahab Workshop | Powered by GarageFlow** is a full-stack workshop operations, customer storefront, and business automation platform built for automobile and motorcycle repair workshops in Pakistan (`Multan, Punjab`). It replaces paper registers and ad-hoc WhatsApp notes with one integrated operational platform using **PKR** currency (integer-paisa math), **`Asia/Karachi`** scheduling, role-based staff access, a public workshop storefront (`/workshop`), customer self-service booking (`/book`) and quotation approval (`/estimate/:token`), transactional spare-parts inventory, CSV data migration (`/imports`), SHA-256 verified SQLite backup/recovery, first-run onboarding (`/setup`), owner go-live gate (`/pilot`), and a deterministic 7-rule automation engine.

---

## Key Capabilities

### Operational Modules & Public Workflows
1. **Overview (`/`)** — Live database-derived KPIs (today's appointments, active repair jobs, vehicles ready for collection, pending customer approvals, collected revenue, outstanding balance, low-stock parts), job pipeline breakdown, recent payments, and activity timeline.
2. **Appointments (`/appointments`)** — Agenda list, Weekly Calendar, and Monthly Calendar views; walk-in and scheduled bookings; mechanic overlap conflict detection (`409 BOOKING_CONFLICT`); one-click conversion into Job Cards; plus a public unauthenticated booking page (`/book`) protected by workshop hours, weekly holiday checks, concurrent bay limits, duplicate phone guards, rate limiting, and honeypot validation.
3. **Job Cards (`/job-cards`, `/job-cards/:id`)** — Custom workshop prefixes (`JC-YYYY-XXXX`), 7-stage repair workflow (`Booked → Inspection → Awaiting Approval → In Progress → Parts Pending → Ready for Collection → Delivered`), mechanic assignment, inspection findings, labour charges, transactional spare-part consumption/returns, public estimate approval links (`/estimate/:token` with 256-bit SHA-256 hashed tokens and expiration enforcement), activity timeline, and A4 printable job cards (`/print/job-card/:id`).
4. **Customers (`/customers`)** — Searchable, filterable, paginated customer directory with full vehicle list, repair history, invoice ledger, exact PKR outstanding balance, and delete/archive protection.
5. **Vehicles (`/vehicles`)** — Multi-vehicle support per customer covering cars and motorcycles, registration tracking, engine details, odometer updates, and complete service history.
6. **Inventory (`/inventory`)** — Spare parts catalogue with SKU, cost/sell prices, reorder thresholds, supplier purchase entries, manual stock adjustments, and full stock-movement ledger. Atomic SQL transactions block accidental negative stock.
7. **Services (`/services`)** — Standard workshop service catalogue (car, motorcycle, or both) with default PKR labour charges and bay duration estimates.
8. **Invoices (`/invoices`, `/invoices/:id`)** — Sequential PKR invoices (`INV-YYYY-XXXX`) linked to job cards, configurable owner tax rates (bps), discounts, partial and full payment recording across configurable methods (`Cash`, `Bank Transfer`, `JazzCash / Easypaisa`, `POS Card`), payment receipts (`RCP-YYYY-XXXX`), and printable receipts (`/print/invoice/:id`).
9. **Automations (`/automations`)** — 7-rule deterministic automation engine with `Asia/Karachi` scheduling, DB lease locking against duplicate concurrent runs, startup catch-up after restarts, idempotent alert deduplication, execution logs, WhatsApp click-to-chat (`wa.me`) prefilled message links, and optional SMTP email delivery.
10. **Reports (`/reports`)** — Live operational & financial reports (daily, weekly, and monthly revenue series; payment method breakdown; outstanding receivables; labour vs parts revenue; parts COGS & purchases; estimated gross profit; most frequently serviced vehicles; most common repair categories) with formula-safe RFC-4180 CSV exports.
11. **Team (`/team`)** — Staff accounts with server-side RBAC (`Owner / Admin`, `Service Advisor`, `Mechanic / Technician`, `Cashier`), activation/suspension (with last-owner protection), and strong password policy enforcement.
12. **Settings (`/settings`)** — Workshop identity, logo upload (PNG/JPEG/WebP magic-byte validated), operating hours, weekly holidays, booking slot length, concurrent bay limit, tax & numbering sequences, payment methods, password change & multi-session sign-out, owner-only audit logs, **SQLite Backup & Recovery**, and development-only demo reset.
13. **Real Workshop Onboarding (`/setup`)** — First-run setup wizard when no workshop exists (or in production builds where demo seeding is disabled) to configure workshop identity, owner credentials, operating hours, and starter catalogs.
14. **Workshop Operator Guide (`/help`)** — Built-in searchable role guide with interactive flip checklists covering everyday workshop procedures.
15. **CSV Data Migration & Import Center (`/imports`)** — Owner-only import pipeline for Customers, Vehicles, Spare Parts, and Services with downloadable templates, column mapping, dry-run duplicate/validation checks, explicit confirmation dialog, atomic SQLite commits, and formula-safe CSV exports.
16. **Al Wahab Public Storefront (`/workshop`, `/site`)** — Customer page built around a working drawing of a four-cylinder engine. Pick a fault and the engine shows it, explains it and fills in the booking form. Also has the rate list, hours and Google Maps link.
17. **Owner Pilot Monitor & Activation Gate (`/pilot`)** — 11-point production go-live gate, 15-point owner verification checklist, all-role in-app pilot feedback & owner triage, parallel manual-register reconciliation log, 13-step real-job workflow tracker, and zero-PII sanitized diagnostics JSON export.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, React Router v8 (`react-router`), Astryx Design System (`@astryxdesign/core`, `@astryxdesign/theme-neutral`, custom `garageflow` theme), `lucide-react`, 60fps CSS/SVG/Canvas motion primitives
- **Backend:** Node.js 24, Express 5, TypeScript, Zod, Helmet (CSP + security headers), double-submit CSRF + Origin validation, `express-rate-limit`, `cookie-parser`, Nodemailer
- **Database:** SQLite via Node.js 24 built-in `node:sqlite` (`DatabaseSync` & native `backup()`), isolated behind `DatabaseDriver` + repository interfaces (`src/server/db/driver.ts`)
- **Testing:** Vitest + Supertest + Astryx Doctor

---

## Prerequisites & Installation (Windows 11 / Linux)

- **Node.js:** `v22.13+` / `v24.x` (tested on `v24.14.0`)
- **npm:** `10+`

```powershell
# 1. Install dependencies
npm install

# 2. Copy and configure environment variables
copy .env.example .env

# 3. Apply database migrations
npm run db:migrate

# 4. Optional (development only): seed demo workshop data
npm run db:seed
```

For real production deployment (empty DB ready for `/setup` onboarding), omit `npm run db:seed` and start with `NODE_ENV=production`.

---

## Environment Variables (`.env.example`)

See [.env.example](.env.example):

| Variable | Default | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `development` | Set to `production` in pilot/live deployments (disables demo seeding, demo logins, and demo reset) |
| `PORT` | `4000` | Express API & production static server port |
| `APP_URL` | `http://localhost:5173` | Primary browser origin (used in CORS allowlist) |
| `ALLOWED_ORIGINS` | *(blank)* | Optional comma-separated additional allowed HTTPS origins |
| `ALLOW_DEMO_MODE` | `true` | Ignored (always false) when `NODE_ENV=production`; set `false` in dev to test `/setup` |
| `HOSTED_DEMO` | *(blank)* | Set to `true` only for the public preview. The real database is never opened. See [Public preview](#public-preview) |
| `DATABASE_PATH` | `./data/garageflow.db` | Persistent SQLite database path |
| `BACKUP_DIR` | `./data/backups` | Directory for timestamped SQLite backups |
| `SESSION_COOKIE_NAME` | `gf_session` | HTTP-only session cookie name |
| `SESSION_TTL_HOURS` | `168` | Session expiration (hours) |
| `COOKIE_SECURE` | *(auto)* | Defaults to `true` in production (`HTTPS` required), `false` in local HTTP dev |
| `AUTOMATION_INTERVAL_MS` | `300000` | Automation scheduler poll interval (ms) |
| `BACKUP_CHECK_INTERVAL_MS` | `900000` | Daily scheduled backup check interval (ms) |
| `TIMEZONE` | `Asia/Karachi` | Workshop calendar timezone |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | *(blank)* | Optional SMTP email transport; skipped gracefully when blank |

---

## Running, Building & Health Checks

```powershell
# Start Express backend (:4000) and Vite frontend (:5173) in development
npm run dev

# Build frontend (dist/client) and backend (dist/server)
npm run build

# Validate Astryx build compliance
npx astryx doctor --built dist/client

# Run the built production server (serves API + dist/client on http://localhost:4000)
npm start

# Run automated unit, workflow, security, backup/restore & pilot readiness tests
npm test

# Development only: reset sample demo workshop data cleanly
npm run db:reset-demo
```

**Operational Endpoints:**
- `GET /api/health` — Minimal liveness probe (`{ status: "ok", service: "garageflow", timestamp }`).
- `GET /api/ready` — Readiness probe verifying SQLite query execution, migration state, integrity check, and absence of restore write locks.

---

## Demo Workshop Credentials (Development Only)

When running in `development` mode with `ALLOW_DEMO_MODE=true`, the seeded workshop (**Al Wahab Workshop (Demo), Multan**) contains clearly labelled fictional records (`(Demo)`, `@example.invalid`, `@garageflow.demo`) so you can test the entire platform immediately. **Demo accounts, demo seeding, and demo reset are completely disabled when `NODE_ENV=production`**, except in the public preview below.

| Role | Email | Password |
| --- | --- | --- |
| **Owner / Admin** | `owner@garageflow.demo` | `DemoPassword123!` |
| **Service Advisor** | `advisor@garageflow.demo` | `DemoPassword123!` |
| **Mechanic (Cars)** | `mechanic@garageflow.demo` | `DemoPassword123!` |
| **Mechanic (Motorcycles)** | `bike-tech@garageflow.demo` | `DemoPassword123!` |
| **Cashier** | `cashier@garageflow.demo` | `DemoPassword123!` |

**Public Routes (No Login Required):**
- Public Workshop Storefront: `/workshop`
- Public Customer Booking Page: `/book`
- Sample Customer Estimate Approval Link (dev seed only): `/estimate/demo-approval-alto-2026`

---

## Public preview

`HOSTED_DEMO=true` runs a safe version for showing the project (`src/server/demo/hostedDemo.ts`):

- Reading uses one shared copy of the sample records, which refuses changes.
- The first change a visitor makes creates a private database for that visitor, found by a random HTTP-only cookie. Other visitors cannot see names or phone numbers typed there.
- Private copies have a size limit, are kept to 30 at a time, and are deleted after 45 idle minutes and on shutdown.
- Owner set-up is closed, requests are limited per address, and `DATABASE_PATH` is never read.

The phone number and opening hours are the workshop's. The rates are market estimates with their sources in [MARKET_RATES.md](docs/pilot/al-wahab/MARKET_RATES.md), and the page says so. Bookings do not reach the workshop. Anything still open is listed in the [business profile](docs/pilot/al-wahab/AL_WAHAB_BUSINESS_PROFILE.md).

---

## Rule-Based Automation Engine

GarageFlow runs a deterministic, rule-based worker (`src/server/automation/engine.ts`) with DB-backed lease locks (`src/server/automation/locks.ts`) and no external AI/LLM APIs:

1. **Appointment Reminders (`appointment_reminder`)** — Alerts 24h and 2h before `scheduled_start`.
2. **Approval Follow-up (`approval_followup`)** — Flags jobs in `Awaiting Approval` longer than 3 hours (configurable).
3. **Low Stock Detection (`low_stock_detection`)** — Alerts when `quantity_on_hand <= reorder_level`.
4. **Vehicle Collection Reminder (`vehicle_collection_reminder`)** — Alerts when a completed vehicle remains `Ready for Collection` longer than 24 hours.
5. **Outstanding Invoice (`outstanding_invoice`)** — Marks unpaid/partial invoices past `due_date` as `overdue` and issues daily alerts until settled.
6. **Service Retention (`service_retention`)** — Triggers follow-up reminders 30, 60, and 90 days after a vehicle's latest `delivered` job.
7. **Daily Business Summary (`daily_business_summary`)** — Summarizes appointments, completed jobs, collected PKR payments, and pending approvals at the configured `Asia/Karachi` end-of-day hour (plus startup catch-up for missed runs).

> **WhatsApp Delivery Honesty:** GarageFlow generates prefilled `https://wa.me/...` click-to-chat URLs for staff to open in WhatsApp Web or mobile. It never claims automatic background WhatsApp delivery without an official WhatsApp Business API integration.

---

## Pilot & Deployment Documentation

- [Architecture Documentation](docs/ARCHITECTURE.md)
- [Security Audit & Hardening Report](docs/SECURITY_AUDIT.md)
- [Backup & Recovery Runbook](docs/BACKUP_RECOVERY.md)
- [Production Deployment Guide](docs/DEPLOYMENT.md)
- [Pilot Readiness Report](docs/PILOT_READINESS_REPORT.md)
- [Al Wahab Business Profile](docs/pilot/al-wahab/AL_WAHAB_BUSINESS_PROFILE.md)
- [Al Wahab Pilot Report](docs/pilot/al-wahab/AL_WAHAB_PILOT_REPORT.md)
- [Al Wahab Owner Acceptance Form](docs/pilot/al-wahab/OWNER_ACCEPTANCE.md)
- [Workshop Onboarding Checklist](docs/pilot/al-wahab/WORKSHOP_ONBOARDING.md)
- [Staff Training Exercises & Role Guides](docs/pilot/al-wahab/STAFF_TRAINING_EXERCISES.md)

---

## Credits & Design Tooling Attribution

- **Unslop** by Damir Sokolovsky ([@heydamir](https://x.com/heydamir), [heydamir.design/unslop](https://heydamir.design/unslop), [github.com/heydamir/unslop](https://github.com/heydamir/unslop)) — used under **CC BY 4.0** for visual craft auditing and interface refinement.
- **Astryx Design System** (`@astryxdesign/core`, `@astryxdesign/theme-neutral`, `@astryxdesign/cli`) — primary component and theming system.
- **Hallmark** (`Nutlope/hallmark`) — visual direction and design discipline.
- **Hairline UI** (`hairlineui.com`) — interactive workflow reference and `fix-mobile` mobile verification methodology.
- **21st.dev** (`21st.dev/mcp`) — UI pattern discovery.
