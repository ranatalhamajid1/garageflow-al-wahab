# GarageFlow Security Audit & Hardening Report (Phase 10)

**Scope:** Complete codebase audit across authentication, sessions, RBAC, IDOR controls, CSRF/CORS, SQLite queries, XSS/CSP, public endpoints, backups, logging, error handling, and production configuration (`D:\garageflow`).

---

## 1. Summary of 17 Audited Areas

| # | Audit Area | Findings & Status After Hardening | Evidence Location |
| --- | --- | --- | --- |
| 1 | **Authentication & Session Management** | Random 256-bit tokens (`generateRandomToken(32)`), SHA-256 hashed in `sessions.token_hash`, `HttpOnly`, `SameSite=Lax`, `Secure` in production, session fixation mitigated by revoking prior session on login. | `src/server/repositories/authRepo.ts`, `src/server/routes/authRoutes.ts` |
| 2 | **Password Hashing & Password Policies** | `scryptSync` with per-user 16-byte random salt (`N=16384`, `keylen=64`) and constant-time `crypto.timingSafeEqual`. Strong password policy (`strongPasswordSchema`: 10–128 chars, upper, lower, number, symbol) enforced for onboarding, team creation, password resets, and self-service password change. | `src/server/crypto.ts`, `src/server/middleware/security.ts`, `src/server/routes/adminRoutes.ts` |
| 3 | **Role-Based Access Control (RBAC)** | Server-side `requireAuth` + `requireRole(...)` enforced on all protected routes. Hardened gaps found during audit: restricted `/api/invoices` read endpoints to `owner`/`service_advisor`/`cashier`, restricted `/api/settings/audit-logs` to `owner`, and blocked deactivation/demotion of the last active `owner`. | `src/server/middleware/auth.ts`, `src/server/routes/invoiceRoutes.ts`, `src/server/routes/adminRoutes.ts`, `src/server/repositories/workshopRepo.ts` |
| 4 | **API Authorization & IDOR Prevention** | Every query scopes strictly by `req.auth.user.workshopId`. Added cross-workshop validation in `vehicleRepo.update()`, `jobCardRepo.create()/update()`, and `appointmentRepo.create()/update()` so foreign `customer_id`/`assigned_mechanic_id` IDs cannot be attached. Restricted `mechanic` updates on `PATCH /api/job-cards/:id` and `PATCH /api/vehicles/:id` to technical fields only. | `src/server/routes/jobCardRoutes.ts`, `src/server/routes/vehicleRoutes.ts`, `src/server/repositories/*.ts` |
| 5 | **CSRF Protection** | Added double-submit CSRF cookie (`gf_csrf`, `SameSite=Lax`) paired with `X-CSRF-Token` constant-time header comparison and `Origin` header validation for all cookie-authenticated mutating requests (`POST`/`PATCH`/`PUT`/`DELETE`). | `src/server/middleware/security.ts`, `src/client/lib/api.ts` |
| 6 | **SQL Injection Prevention** | All SQL statements across all 13 repositories and backup/auth modules use parameterized bound `?` placeholders via `node:sqlite` `prepare()`. No user strings are concatenated into SQL syntax. | `src/server/db/driver.ts`, `src/server/repositories/*.ts` |
| 7 | **XSS Prevention** | React 19 auto-escapes JSX content, no `dangerouslySetInnerHTML` anywhere in `src/client/`, strict Helmet CSP (`script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`), and CSV formula injection neutralized (`=`, `+`, `-`, `@`, `\t`, `\r` prefixed with `'`). | `src/server/app.ts`, `src/server/repositories/reportRepo.ts`, `src/client/**/*.tsx` |
| 8 | **Input Validation** | Every request body passes strict Zod schemas (`parseBody`) and route IDs pass `parsePositiveInt`. Malformed JSON returns structured `400 INVALID_JSON`. | `src/server/middleware/validate.ts`, `src/server/routes/*.ts` |
| 9 | **Public Booking Endpoint Abuse** | Tightened `POST /api/public/appointments` rate limit (`10 / 15min`), added invisible `website` honeypot validation, enforced future time & 90-day horizon, enforced `Asia/Karachi` operating hours & weekly holidays, enforced `max_concurrent_bookings` bay capacity, and blocked duplicate bookings from the same phone within ±60 minutes. | `src/server/routes/publicRoutes.ts`, `src/server/app.ts` |
| 10 | **Customer Estimate Approval Token Security** | Upgraded tokens to 256-bit random base64url (`generateRandomToken(32)`), indexed by SHA-256 `approval_token_hash` (migration `002`), rate-limited both `GET` and `POST`, enforced expiry (`410 ESTIMATE_EXPIRED`), blocked draft approvals (`409 ESTIMATE_NOT_SENT`), and blocked replay after response/superseding (`409`). | `src/server/repositories/estimateRepo.ts`, `src/server/db/migrations/002_pilot_hardening.ts` |
| 11 | **Login Brute-Force Protection** | `express-rate-limit` (`loginRateLimitMax: 20` per 15-minute window on `/api/auth/login`), generic `401 INVALID_CREDENTIALS` message (no user enumeration). | `src/server/app.ts`, `src/server/routes/authRoutes.ts` |
| 12 | **Session Expiration & Revocation** | Server-side session TTL (`SESSION_TTL_HOURS=168`), immediate revocation on logout, password change, team password reset, and staff suspension, plus `POST /api/auth/logout-all` and periodic purge of expired sessions. | `src/server/repositories/authRepo.ts`, `src/server/automation/scheduler.ts` |
| 13 | **Sensitive Information in Logs** | Structured logger (`src/server/logger.ts`) redacts keys matching `/password|secret|token|cookie|authorization|smtp_pass|csrf|hash/i` and sanitizes `/api/public/estimates/[redacted]` from HTTP access logs. | `src/server/logger.ts` |
| 14 | **Environment Variables & Secrets** | Zero secrets committed in repo; `.env` is `.gitignore`d; production mode disables demo seeding, blocks demo credentials in `authenticate()` and `validateSession()`, and rejects `POST /api/settings/reset-demo` with `403 DEMO_DISABLED`. | `src/server/config.ts`, `src/server/db/seed.ts`, `.gitignore` |
| 15 | **Production Error Handling** | Global Express error handler catches unknown errors, logs safely with `requestId`, and returns generic `500 INTERNAL_ERROR` JSON with zero stack traces. | `src/server/app.ts` |
| 16 | **Security Headers & CORS** | Helmet CSP, `X-Frame-Options` / `frame-ancestors 'none'`, `referrer-policy: no-referrer`, `x-powered-by` disabled, `trust proxy: 1`, and strict CORS origin allowlist matching same-host or `ALLOWED_ORIGINS` / `APP_URL`. | `src/server/app.ts`, `src/server/middleware/security.ts` |
| 17 | **File Upload & Backup Path Security** | Logo uploads (`logo_data_url`) strictly accept PNG/JPEG/WebP only (`<= 256 KB`), verified via binary magic bytes (`89 50 4E 47`, `FF D8 FF`, `RIFF....WEBP`) rejecting SVG/HTML; served at `/api/public/logo` with `X-Content-Type-Options: nosniff` & `CSP: default-src 'none'`. Backup downloads/restores enforce strict filename regex and resolved-directory containment. | `src/server/middleware/security.ts`, `src/server/backup/backupService.ts` |

---

## 2. Route-by-Route Authorization Matrix

| Route Group | Endpoint(s) | Required Auth / Role | Key Protections |
| --- | --- | --- | --- |
| Health / Ready | `GET /api/health`, `GET /api/ready` | Public | Minimal safe status; no paths or secrets exposed |
| Setup | `GET /api/setup/status`, `POST /api/setup/initialize` | Public (one-time) | Setup rate limit, `409 ALREADY_INITIALIZED`, logo magic bytes, strong owner password |
| Auth | `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/csrf` | Public / Session | Brute-force limiter, session fixation revocation, production demo block |
| Auth (Self) | `GET /api/auth/me`, `POST /api/auth/change-password`, `POST /api/auth/logout-all` | Any Authenticated | Current password check, CSRF, revokes other sessions |
| Public | `GET /api/public/workshop`, `GET /api/public/logo`, `POST /api/public/appointments`, `GET/POST /api/public/estimates/:token*` | Public | Rate limits, honeypot, hours/holiday/capacity/dup phone guards, SHA-256 token lookup, expiry & replay checks |
| Dashboard | `GET /api/dashboard/overview` | Any Authenticated | Scoped by `workshopId` |
| Customers | `GET` (all roles), `POST/PATCH` (`owner`, `service_advisor`, `cashier`), `POST /:id/archive`, `DELETE` (`owner`, `service_advisor`) | Authenticated + Role | Safe delete check (blocks active vehicles/jobs/invoices) |
| Vehicles | `GET` (all roles), `POST/DELETE` (`owner`, `service_advisor`), `PATCH` (`owner`, `service_advisor`, `mechanic`) | Authenticated + Role | Mechanics restricted to mileage/engine/notes; cross-workshop customer IDOR blocked |
| Appointments | `GET` (all roles), `POST/PATCH/POST :id/convert/DELETE` (`owner`, `service_advisor`) | Authenticated + Role | Mechanic slot conflict detection, workshop-scoped FK validation |
| Job Cards | `GET` (all roles), `POST /`, `DELETE` parts/labour, `POST :id/estimates`, `POST /estimates/:id/send` (`owner`, `service_advisor`), `PATCH /:id`, `POST :id/status`, `POST :id/labour`, `POST :id/parts` (`owner`, `service_advisor`, `mechanic`) | Authenticated + Role | Mechanics cannot reassign mechanic or overwrite complaints/category; atomic inventory stock deduction |
| Inventory | `GET` (all roles), `POST/PATCH/purchase/adjust` (`owner`, `service_advisor`), `DELETE` (`owner`) | Authenticated + Role | `CHECK (quantity_on_hand >= 0)` + SQLite transaction prevents negative stock |
| Invoices & Payments | `GET`, `POST /from-job/:id`, `POST /:id/payments` | `owner`, `service_advisor`, `cashier` | Mechanics receive `403 FORBIDDEN`; overpayment & void invoice payments rejected |
| Automations | `GET` (all roles), `POST /run` (`owner`, `service_advisor`), `PATCH /rules/:key` (`owner`) | Authenticated + Role | DB lease locks + idempotent `dedupe_key` |
| Reports | `GET /summary`, `GET /export.csv` | `owner`, `service_advisor`, `cashier` | Formula injection sanitized in CSV cells |
| Team | `GET` (all roles), `POST/PATCH/reset-password` (`owner`) | Authenticated + Role | Strong passwords enforced; cannot deactivate/demote last active owner |
| Settings & Audit | `GET /` (all roles), `PATCH /workshop`, `POST/PATCH /payment-methods`, `GET /audit-logs`, `POST /reset-demo` (`owner`) | Authenticated + Role | `reset-demo` returns `403 DEMO_DISABLED` in production |
| Backups | `GET /`, `PATCH /config`, `POST /`, `POST /:file/validate`, `GET /:file/download`, `POST /:file/restore` | `owner` | Strict filename regex, read-only SQLite integrity verify, `"RESTORE"` confirmation, mandatory pre-restore backup |

---

## 3. Issues Discovered During Audit & Fixed

1. **Missing CSRF Protection on Cookie-Auth Endpoints** — Added double-submit `gf_csrf` cookie + `X-CSRF-Token` validation and `Origin` checks across backend middleware and `src/client/lib/api.ts`.
2. **Permissive Helmet Config (`contentSecurityPolicy: false`) & Missing CORS Policy** — Replaced with an explicit strict CSP and host/allowlist CORS middleware.
3. **Demo Seeding / Login / Reset Reachable Without Production Guard** — Added `isProduction()` and `isDemoModeAllowed()` checks disabling seeding, logins, sessions, and `POST /api/settings/reset-demo` in production.
4. **Public Estimate Tokens Stored Plaintext Only & Missing Expiry Enforcement** — Added `approval_token_hash` SHA-256 index, increased entropy to 32 bytes, rate-limited `GET /estimates/:token`, and enforced `410 ESTIMATE_EXPIRED` & `409 ESTIMATE_NOT_SENT`.
5. **Overly Broad Role Access on Financial & Audit Endpoints** — Restricted `/api/invoices*` reads to `owner`, `service_advisor`, `cashier` (excluding `mechanic`) and `/api/settings/audit-logs` strictly to `owner`.
6. **Over-Permissive Mechanic Mutations & Cross-Workshop IDORs** — Restricted mechanic updates on job cards and vehicles to technical fields only, added workshop ownership verification on assigned mechanics/customers, and blocked removing the last active owner.
7. **CSV Formula Injection Risk** — Prefixed spreadsheet formula trigger characters (`=`, `+`, `-`, `@`, `\t`, `\r`) with `'` in `csvEscape()`.
8. **Public Booking Missing Abuse Guards** — Added honeypot field, future-date & 90-day bounds, operating-hours & holiday validation, concurrent bay cap, and 60-minute duplicate phone blocking.

---

## 4. Remaining Operational Risks (Pilot Deployment Notes)

- **HTTPS Termination Required:** `COOKIE_SECURE=true` prevents session transmission over plain HTTP; deploy behind Caddy/Nginx/platform TLS termination.
- **Single-Host Rate Limiting:** `express-rate-limit` uses in-memory storage (appropriate for single-node SQLite deployments; do not scale horizontally to multiple stateless nodes sharing one SQLite file).
- **Backup Off-Host Storage:** Local disk backups protect against accidental deletion or corruption, not disk hardware loss — operators should periodically download backups from **Settings → Backup & Recovery** to external storage.
