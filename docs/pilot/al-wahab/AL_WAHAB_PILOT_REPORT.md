# Al Wahab Workshop | Powered by GarageFlow — Final Pilot Readiness Report

- **Date:** December 13, 2026
- **Business Identity:** Al Wahab Workshop (Multan, Punjab, Pakistan) — Single-Workshop Edition
- **Currency & Timezone:** `PKR` (paisa integer precision) · `Asia/Karachi`
- **Owner Approval Status:** **Pending Owner Verification & Sign-Off** *(No real customer data has been imported, and this pilot has NOT yet been claimed live/successful in real workshop service until Al Wahab Workshop's owner signs off and compares manual records against live entries.)*

---

## 1. Actual Modules Implemented

All core GarageFlow MVP & Phase 10–25 pilot modules are implemented and integrated against persistent SQLite (`node:sqlite`, WAL mode, schema migrations `001`–`003`):

- **Core Operations:** Overview (`/`), Appointments (`/appointments`), Job Cards (`/job-cards`, `/job-cards/:id`), Customers (`/customers`), Vehicles (`/vehicles`), Inventory (`/inventory`), Services Catalog (`/services`), Invoices & Payments (`/invoices`), Operational Reports (`/reports`).
- **Automation & Communication:** Rule-based Automation Engine (`/automations`, 7 deterministic rules, `Asia/Karachi` scheduler, consent-aware click-to-chat WhatsApp links, optional SMTP email transport).
- **Administration & Onboarding:** Team & RBAC (`/team`), Workshop Settings & Backup/Recovery (`/settings`), First-Run Workshop Setup Wizard (`/setup`), Operator Help & Guide (`/help`), Data Migration & CSV Import Center (`/imports`).
- **Public Customer Flows:** Public Appointment Request (`/book`) and Tokenized Estimate Approval Portal (`/approve/:token`), both unauthenticated and locked down against abuse.

---

## 2. Business-Specific Customizations (Al Wahab Workshop Edition)

- **Workshop Branding (`index.html`, `WorkshopLayout.tsx`, `workshopRepo.ts`):** Clean text-based branding (`Al Wahab Workshop | Powered by GarageFlow` for live workshops; `DEMO WORKSHOP · Powered by GarageFlow` when seeded demo mode is active). No invented logo or unverified claims are hardcoded.
- **Unverified Public Information Guard (`SetupWizardPage.tsx`, `SettingsPage.tsx`):** Google Maps reference details (`Al Wahab Auto Motor Workshop`, `5CMR+3HF, Railway Colony / Jalilabad Colony, Multan`, `0333 6191567`, preliminary service list) are excluded from automatic live defaults. A preliminary draft loader in `/setup` and `/settings` explicitly marks entries unverified until `profile_verified_by_owner` is confirmed by the owner.
- **Role-Specific Operational Desks (`OverviewPage.tsx`, `WorkshopLayout.tsx`):**
  - **Owner / Manager:** Full workshop KPI dashboard, financials, team, CSV migration, settings, and SQLite backup/restore.
  - **Service Advisor / Reception:** One-step **Walk-In Intake** modal (`POST /api/customers/quick-walkin`) creating Customer + Vehicle + Open Job Card atomically, plus customer phone search, appointments, estimates, and WhatsApp follow-up links.
  - **Mechanic / Technician:** Dedicated **My Assigned Repair Jobs** queue on `/`, inspection & repair progress notes, spare part requests, and restricted navigation (`Invoices`, `Reports`, `Import Center`, `Team` hidden on frontend and blocked `403` on backend).
  - **Cashier:** Dedicated **Cashier Billing & Collection Desk** on `/` and `/invoices` for partial/full cash & bank transfer payments (`PKR` paisa math), overdue tracking, and printable receipts.
- **Live Bilingual UI Support (`UiLanguageProvider`, `src/shared/i18n.ts`):** Live `EN / اردو` toggle in TopNav switches workspace labels between English and Roman Urdu (`Jaiza`, `Rozmarra Kaam`, `Gahak`, `Gaariyan`, `Bills / Invoices`, `Paighamaat & Alerts`) without page reload.
- **Al Wahab Financial & Performance Reporting (`reportRepo.ts`, `ReportsPage.tsx`):** Separates Collected Payments (cash in), Total Invoiced, Unpaid Receivables, Labour Income, Spare Parts Expenditure / Consumed COGS, Estimated Gross Margin, Completed Repair Jobs, Mechanic Workload, Repeat Customers (`2+` visits), and Most Frequent Services.

---

## 3. Existing Data Migration

- **Import Center (`/imports`, `src/server/import/importService.ts`, `src/server/routes/importRoutes.ts`):** Owner-only CSV migration supporting **Customers**, **Vehicles**, **Spare Parts**, and **Services**.
- **Safety & Auditability:**
  - RFC-4180 CSV parser (`src/shared/csv.ts`) with formula-injection protection on export.
  - Selectable column mapping, dry-run validation preview, and duplicate detection (phone number for customers, uppercase registration plate for vehicles, SKU for parts, normalized name for services).
  - Atomic database transaction commits (`db.transaction(...)`) creating initial `purchase` stock movements when opening inventory is imported.
  - Persistent audit log in `import_logs` (`migration 003_al_wahab_digitization.ts`).
  - Zero automatic seeding of real customer data into production databases.

---

## 4. Security Audit & Enforcement Summary

Verified controls active across backend and frontend (`docs/SECURITY_AUDIT.md`):

- **Authentication & Sessions:** Server-side DB-backed random session tokens stored in `HTTP-only`, `SameSite=Lax` cookies (`Secure` when HTTPS / `COOKIE_SECURE=true`), scrypt password hashing, login brute-force rate limiting, and session revocation.
- **CSRF Protection:** State-changing authenticated routes enforce `X-CSRF-Token` validation matching session state (`src/server/routes/authRoutes.ts` & middleware).
- **Role-Based Access Control (RBAC) & Field Scoping:** Enforced server-side across all routes; mechanics are restricted from financial endpoints (`/api/invoices` -> `403`) and cannot reassign mechanics (`PATCH /api/job-cards/:id` with `assigned_mechanic_id` -> `403`).
- **Public Token Security:** Estimate approval links use high-entropy signed/stored tokens restricted to single estimate actions with expiration checks and replay protection.
- **Production Demo Locks:** With `NODE_ENV=production` and `ALLOW_DEMO_MODE=false`, demo accounts are never auto-seeded and demo reset endpoints return `403`.
- **SQL & Output Safety:** Parameterized `node:sqlite` queries, strict input validation, zero raw `<div>`/`<span>` violations checked via Astryx Doctor, and sanitized error responses without stack-trace leaks in production.

---

## 5. Testing Evidence (Latest Verified Runs)

### Automated Test Suite (`npm test` -> Vitest v5.1.2)
- **Result:** **4 test files passed (4), 11 tests passed (11)** (`1.85s`).
  - `tests/money-time.test.ts` — **5/5 passed** (`pkrToPaisa`, formatting, `Asia/Karachi` time helpers).
  - `tests/workflow.test.ts` — **3/3 passed** (full workflow, auth/session revocation/RBAC, duplicate automation guards).
  - `tests/pilot-readiness.test.ts` — **2/2 passed** (real onboarding, full car/bike lifecycle, estimates, inventory, invoices, backup/restore, CSRF/RBAC/mechanic field scoping/IDOR/production demo lock).
  - `tests/al-wahab-week-simulation.test.ts` — **1/1 passed** (745ms): Simulated 1 full Al Wahab business week including CSV migration (`Customers`, `Vehicles`, `Spare Parts`, `Services`), walk-in intake, customer estimate rejection & revised re-approval, negative-stock prevention (`400`), overdue partial cash invoice (`PKR 4,000`), repeat-customer & 30-day service retention tracking, Urdu template + `whatsapp_opt_in=0` enforcement, mechanic RBAC checks (`403`), `/api/ready` (`schemaVersion: "003"`), and full SQLite backup & restore verification.

### Typecheck, Build & Design Gate
- `npm run build` (`tsc --noEmit && vite build && tsc -p tsconfig.server.json`): **Exited 0** (`3194` modules transformed cleanly).
- `npx astryx doctor --built dist/client`: **Exited 0** (`pass: 14, warn: 1, fail: 0`; `0` raw buttons without actions across `112` source files; `3674` Core props checked with `0` errors; single `[warn]` relates only to PATH ordering on `node_modules/.bin/astryx.cmd`).

---

## 6. Staff Workflow Verification (Live Browser QA)

Verified live against the built server (`http://localhost:4002`) across Desktop (`1440x900`) and Mobile (`375x812`):

- **Owner (`owner@garageflow.demo`):** Confirmed title `Al Wahab Workshop | Powered by GarageFlow`, all 9 Phase 20 KPI cards on `/`, Walk-In Intake dialog open/close, live EN / Roman Urdu UI switching, `/imports` 4-tab layout & 2-row CSV duplicate-detection preview (`2` ready, `0` errors), `/reports` Revenue vs. Margin separation + Mechanic Workload + Most Frequent Services, and `/automations` EN / Urdu WhatsApp template editors.
- **Mechanic (`mechanic@garageflow.demo`):** Verified `Invoices`, `Reports`, `Import Center`, and `Team` links are hidden from navigation and `/` renders the `Mechanic Bay Workspace` with `My Assigned Repair Jobs (2)`.
- **Cashier (`cashier@garageflow.demo`):** Verified `/` renders `Cashier Billing & Collection Desk` and `/invoices` loads live balance status (`Overdue`, `Partial`, `Paid`).
- **Mobile (`375x812`):** Measured `html`, `body`, and `[role="main"]` bounding widths (`360px` inside `375px` viewport with scrollbar) and horizontal wheel scroll (`bodyX = 0`) across `/`, `/imports`, `/reports`, and `/automations` — **`0px` horizontal overflow**, working mobile navigation drawer, and **`0` page/CSP errors** (`1` benign `ResizeObserver loop` warning once on `/imports`).

---

## 7. Automation Testing

- Verified all 7 deterministic automation rules (`appointment_reminder`, `approval_follow_up`, `low_stock`, `vehicle_collection`, `outstanding_invoice`, `service_retention`, `daily_summary`) in `src/server/automation/engine.ts` with idempotent alert keys and execution run logs (`automation_runs`).
- Verified `GET/PATCH /api/automations/templates` with English (`en`) and Urdu-friendly (`ur`) templates (`DEFAULT_WHATSAPP_TEMPLATES`).
- Verified customer `whatsapp_opt_in = 0` strictly suppresses generated `whatsapp_url` links (`null`) even when overdue alerts fire.
- Verified WhatsApp relies solely on prefilled click-to-chat (`wa.me`) URLs and never falsely claims automated background delivery.

---

## 8. Backup & Restore Testing

- Verified `POST /api/backups` and `POST /api/backups/:filename/restore` (requiring explicit `RESTORE` confirmation) in both `tests/pilot-readiness.test.ts` and `tests/al-wahab-week-simulation.test.ts`.
- Verified consistent SQLite backup (`vacuum/backup` file creation), pre-restore snapshot creation (`pre_restore` file), PRAGMA integrity checks (`integrity.ok === true`), scheduler pause/resume hooks during restore, and rollback verification removing post-backup mutations cleanly.

---

## 9. Staging Readiness

- Isolated production dry-run executed locally on `http://localhost:4001` (`NODE_ENV=production`, `ALLOW_DEMO_MODE=false`, temporary SQLite DB & backup directory under `%TEMP%\gf-staging-dryrun`, `TZ=Asia/Karachi`):
  - Database auto-applied migrations `001_initial_schema`, `002_pilot_hardening`, and `003_al_wahab_digitization`.
  - Server logged `mode: "production"`, `demoModeAllowed: false`, `workshopConfigured: false`.
  - `GET /api/health` -> `200` `{"status":"ok","service":"garageflow",...}`.
  - `GET /api/ready` -> `200` `{"status":"ready","database":"ok","schemaVersion":"003","migrationsPending":0}`.
  - `GET /api/setup/status` -> `200` `{"needsSetup":true,"demoModeEnabled":false,"isDemoWorkshop":false,"workshopName":null}`.
- Staging and production configuration templates added cleanly without secrets: [`.env.staging.example`](../../../.env.staging.example) and [`.env.production.example`](../../../.env.production.example).

---

## 10. Known Limitations

1. **Single-Instance SQLite Host Requirement:** Designed intentionally as a single-workshop deployment using local SQLite WAL storage on persistent disk; serverless platforms (e.g., plain Netlify Functions / multi-replica auto-scaling without shared single-writer disk) are incompatible.
2. **WhatsApp Click-to-Chat (No Paid BSP API):** Staff manually tap generated `wa.me` links from Notifications/Invoices/Jobs; no automated outbound WhatsApp Business API delivery is active.
3. **CSV-Only Import Engine:** Staff with `.xlsx` Excel workbooks must first save/export sheets as `.csv` before uploading in `/imports`.
4. **Urdu Translation Scope:** The live `EN / اردو` switch translates primary navigation, Overview headings, and WhatsApp message templates cleanly using Roman Urdu; deeper detailed table labels and legal invoice headings remain standardized in English for workshop accounting clarity.
5. **Workshop Profile Pending Verification:** Owner name, staff list, verified street address, verified phone number, exact opening hours, motorcycle support flag, and actual spare parts stock/prices have not yet been supplied by Al Wahab Workshop.

---

## 11. Owner Approval Status

**Status:** **Pending Owner Verification & Sign-Off**

Before any live workshop usage begins, the Al Wahab Workshop owner must review and verify:
- Legal business name, Multan street address, telephone number(s), operating hours, and weekly holiday (`docs/pilot/al-wahab/AL_WAHAB_BUSINESS_PROFILE.md`).
- Verified service catalog and standard labour prices.
- Whether motorcycle servicing is offered (`supports_motorcycles`).
- Named Owner, Service Advisor, Mechanic, and Cashier accounts created cleanly via `/setup`.
- Initial spare parts inventory and backup schedule configured in `/settings`.

---

## 12. Recommended Next Steps

1. Sit with the Al Wahab Workshop owner in Multan using `docs/pilot/al-wahab/WORKSHOP_ONBOARDING.md` to confirm business details and create real staff accounts on a dedicated single-instance Node.js host (`>= 22.13.0`, persistent SSD, HTTPS reverse proxy, daily off-machine SQLite backup copy).
2. Import verified Services and opening Spare Parts via `/imports` (`/api/imports/templates/...`), leaving Customer and Vehicle history blank unless explicitly exported from existing records and approved by the owner.
3. Run a **parallel 1-week live pilot** tracking 10–15 real jobs side-by-side against paper notebooks (`docs/pilot/al-wahab/DAILY_OPERATIONS_CHECKLIST.md`) and collect staff usability notes (`docs/pilot/al-wahab/PILOT_FEEDBACK_TEMPLATE.md`) before retiring manual notebooks.
