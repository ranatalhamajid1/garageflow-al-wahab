# GarageFlow Architecture

## 1. High-Level System Overview

GarageFlow is structured as a modular TypeScript monorepo inside a single deployable Node.js application:

- `src/shared/` — Pure domain types, integer-paisa financial arithmetic (`money.ts`), and `Asia/Karachi` calendar utilities + WhatsApp URL normalization (`time.ts`) shared across backend, frontend, and tests.
- `src/server/` — Express 5 REST API, authentication/RBAC middleware, isolated SQLite driver, idempotent migrations, repository modules, rule-based automation engine, and demo seeder.
- `src/client/` — React 19 + React Router v8 + Astryx Design System SPA with custom `garageflow` theme, 12 operational modules, public customer booking/estimate approval pages, and A4 print sheets.
- `tests/` — Vitest unit and Supertest end-to-end integration tests running against isolated `:memory:` SQLite databases.

In development (`npm run dev`), Vite serves the React client on `:5173` and proxies `/api/*` to Express on `:4000`. In production (`npm start`), Express serves both `/api/*` and the compiled `dist/client` static bundle from `:4000`.

---

## 2. Database Isolation & Integrity (`src/server/db/`)

### Driver Abstraction (`DatabaseDriver`)
All SQL queries go through `DatabaseDriver` (`src/server/db/driver.ts`), currently implemented by `NodeSqliteDriver` wrapping Node.js 24's built-in `node:sqlite` (`DatabaseSync`).
- Parent directories are created automatically before opening the database file.
- `PRAGMA journal_mode = WAL`, `PRAGMA foreign_keys = ON`, and `PRAGMA busy_timeout = 5000` are enabled at connection open.
- Nested `db.transaction(fn)` calls use `BEGIN IMMEDIATE` at depth `0` and SQL `SAVEPOINT` / `RELEASE SAVEPOINT` / `ROLLBACK TO SAVEPOINT` at depth `> 0`, allowing repository methods to compose safely inside larger transactions.
- Because repositories accept `DatabaseDriver` rather than importing `node:sqlite`, migrating to `better-sqlite3` or PostgreSQL later only requires writing a new driver adapter.

### Schema & Core Invariants (`001_initial_schema.ts`)
23 relational tables cover workshops, users, sessions, payment methods, customers, vehicles, services catalog, appointments, job cards, labour lines, inventory items, job card parts, stock movements, estimates, estimate items, invoices, payments, job card events, automation rules, automation runs, notifications, audit logs, and schema migrations.

Key invariants enforced at both repository and SQL `CHECK` constraint levels:
- **Financial Precision:** All money is stored as integer **paisa** (`1 PKR = 100 paisa`) and tax rates as integer **basis points** (`1600 = 16%`). Overpayments (`amount_paisa > balance_paisa`) and discounts exceeding subtotal are rejected.
- **Inventory Consistency:** Consuming spare parts on a job card checks stock, decrements `inventory_items.quantity_on_hand`, snapshots cost & sell prices in `job_card_parts`, and inserts a `stock_movements` ledger row inside a single transaction. Returning a part restores stock and logs `job_return`. `CHECK (quantity_on_hand >= 0)` prevents negative balances at the database level.
- **Booking Conflict Detection:** Staff/walk-in appointments with an assigned mechanic check for overlapping active slots (`scheduled_start < end AND scheduled_end > start`) and return `409 BOOKING_CONFLICT`.

---

## 3. Authentication, Sessions & RBAC

- **Password Hashing:** `node:crypto` `scryptSync` with 16-byte random salt (`scrypt$16384$<salt>$<hash>`) verified with `crypto.timingSafeEqual`.
- **Server-Side Sessions:** `POST /api/auth/login` generates a 32-byte random token, stores its SHA-256 hash in `sessions` with `expires_at`, `user_agent`, and `ip_address`, and sets an `HttpOnly`, `SameSite=Lax` cookie (`Secure` in `NODE_ENV=production`).
- **Revocation:** `POST /api/auth/logout`, password resets, and user suspension set `revoked_at` in the database immediately invalidating the cookie.
- **Rate Limiting:** `express-rate-limit` protects `/api/auth/login`, `/api/public/*`, and `/api/*`.
- **Role-Based Permissions (`requireRole`):**
  - `owner`: Full workshop access, team management, settings, rule toggles, demo reset.
  - `service_advisor`: Customers, vehicles, appointments, job cards, estimates, inventory, invoices, reports, manual rule triggers.
  - `mechanic`: View dashboard/customers/vehicles/inventory, update assigned/workshop job cards (inspection findings, notes, status, labour, parts). Blocked from billing, settings, team, and inventory purchases/adjustments.
  - `cashier`: View dashboard/customers/vehicles/invoices/reports, generate invoices, record payments, print receipts. Blocked from mechanical edits, inventory adjustments, settings, team, and automation rules.

---

## 4. Rule-Based Automation Engine (`src/server/automation/`)

- `startAutomationScheduler` runs an immediate `startup_catchup` pass on boot and polls on `AUTOMATION_INTERVAL_MS` (default 5 minutes).
- Each of the 7 rules evaluates live SQLite records using `Asia/Karachi` date boundaries (`src/shared/time.ts`).
- Every notification carries a deterministic `dedupe_key` (`UNIQUE` constraint + `INSERT OR IGNORE`), guaranteeing idempotency across restarts and manual re-runs.
- Every rule execution logs an entry in `automation_runs` (`success` or `failed`, counts, timestamps, and error details).
- Optional SMTP email dispatch via `nodemailer` checks `SMTP_HOST` / `SMTP_USER` / `SMTP_PASS` and records `email_status` (`sent`, `skipped_no_smtp`, or `failed`).

---

## 5. Frontend Design System & Mobile Architecture

- **Astryx Primary System:** All layout, typography, tables, drawers, dialogs, forms, and navigation use `@astryxdesign/core` primitives inside `<Theme theme={garageflowTheme} mode="light">`.
- **Custom Theme (`src/client/theme/garageflow.ts`):** Extends `@astryxdesign/theme-neutral` with the colours of the workshop's own board: sign blue (`#0B4EA2`), kerb yellow (`#FFC91F`), red (`#C8201E`) and shed grey (`#E6ECF2`). Fonts are Barlow and Barlow Condensed. Compiled via `npx astryx theme build`.
- **Customer Pages (`src/client/styles/public.css`):** The painted sign, roller shutter, job card paper and key board are drawn for this workshop, so they use their own markup. Buttons and form fields are still Astryx components, and colours come from theme tokens.
- **Engine (`src/client/engine`):** `model.ts` holds the movement as plain, tested sums (firing order 1, 3, 4, 2). `draw.ts` paints one frame on a canvas. `EngineView.tsx` runs it, and stops when it is off screen or when reduced motion is asked for.
- **Mobile & Print:** `viewport-fit=cover`, `overflow-x: clip`, `>= 16px` touch input sizing on coarse/mobile viewports, `>= 44px` mobile tap targets, horizontal scroll safety for wide data tables, `prefers-reduced-motion: reduce`, and `@media print` rules for A4 job cards and invoice receipts.
