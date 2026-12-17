# Al Wahab Workshop — Final Owner Acceptance & Production Sign-Off

**Application:** Al Wahab Workshop | Powered by GarageFlow (`v0.1.0`, Schema `004`)  
**Target Location:** Multan, Punjab, Pakistan (`PKR`, `Asia/Karachi`)  
**Owner Acceptance Status:** **PENDING — Awaiting In-Person Owner Verification & Sign-Off**

> **Important:** No part of this document implies live approval until the workshop owner physically reviews every section below and completes the signature block. No real workshop data or real customer records have been loaded without owner consent.

---

## 1. Business Profile Verification (15 Required Owner Confirmations)

Public directory/Google Maps information (`Al Wahab Auto Motor Workshop`, `5CMR+3HF, Railway Colony / Jalilabad Colony, Multan`, `0333 6191567`) remains **UNVERIFIED** until confirmed below by the owner inside `/settings`:

| # | Field to Confirm | Owner-Verified Value | Confirmed? |
| --- | --- | --- | --- |
| 1 | Official Workshop Display Name | `_______________________________________` | `[ ] Confirmed` |
| 2 | Exact Physical Address | `_______________________________________` | `[ ] Confirmed` |
| 3 | Verified Google Maps Link | `_______________________________________` | `[ ] Confirmed` |
| 4 | Primary Business Telephone | `_______________________________________` | `[ ] Confirmed` |
| 5 | Workshop WhatsApp Contact | `_______________________________________` | `[ ] Confirmed` |
| 6 | Operating Hours (`PKT`) | `_______________________________________` | `[ ] Confirmed` |
| 7 | Weekly Holiday(s) | `_______________________________________` | `[ ] Confirmed` |
| 8 | Actual Services Offered | `_______________________________________` | `[ ] Confirmed` |
| 9 | Motorcycle Repairs Supported? | `[ ] Yes  [ ] No` | `[ ] Confirmed` |
| 10 | Verified PKR Service Prices | Verified in `/services` | `[ ] Confirmed` |
| 11 | Number of Active Mechanics | `________` | `[ ] Confirmed` |
| 12 | Assigned Staff Roles | Owner / Advisor / Mechanic / Cashier | `[ ] Confirmed` |
| 13 | Opening Spare Parts Inventory | Verified in `/inventory` | `[ ] Confirmed` |
| 14 | Accepted Payment Methods | Verified in `/settings` | `[ ] Confirmed` |
| 15 | Customer Message Language & Consent | `[ ] English  [ ] Urdu-Friendly` (`wa.me` click-to-chat only) | `[ ] Confirmed` |

---

## 2. Functional Workflow Approval (13-Step Real Job Card Lifecycle)

Confirmed on production/staging instance using a live supervised walkthrough (`/pilot` → Parallel Register & First Job):

- `[ ]` 1. Find or register customer (`POST /api/customers` or Walk-In Intake)
- `[ ]` 2. Register vehicle (Car / Motorcycle, registration uniqueness)
- `[ ]` 3. Record customer complaint on Job Card
- `[ ]` 4. Perform vehicle inspection & record notes
- `[ ]` 5. Create repair estimate (labour + parts + discount + tax in integer paisa)
- `[ ]` 6. Obtain customer approval via tokenized `/estimate/:token` link
- `[ ]` 7. Assign mechanic & print workshop job card (`/print/job-card/:id`)
- `[ ]` 8. Issue spare parts & labour atomically (negative stock prevented)
- `[ ]` 9. Update repair progress across workflow stages
- `[ ]` 10. Complete repair (`Ready for Collection` → `Delivered`)
- `[ ]` 11. Generate invoice (`INV-YYYY-XXXX`)
- `[ ]` 12. Record full or partial payment (`RCP-YYYY-XXXX`) & print receipt
- `[ ]` 13. Preserve vehicle & customer service history cleanly

---

## 3. Staff Training Status

Reference: [`STAFF_TRAINING_EXERCISES.md`](./STAFF_TRAINING_EXERCISES.md)

| Role | Staff Member Trained | Operational & RBAC Exercise Passed? | Date |
| --- | --- | --- | --- |
| Owner / Manager | `___________________` | `[ ] Yes  [ ] Needs Practice` | `________` |
| Service Advisor | `___________________` | `[ ] Yes  [ ] Needs Practice` | `________` |
| Mechanic(s) | `___________________` | `[ ] Yes  [ ] Needs Practice` | `________` |
| Cashier | `___________________` | `[ ] Yes  [ ] Needs Practice` | `________` |

---

## 4. Data Import Approval

- `[ ]` Verified that existing notebook / Excel records will only be imported after explicit owner authorization via `/imports` with **Preview & Detect Duplicates** followed by the **Confirm Data Import** dialog (`confirmed: true`).
- `[ ]` Verified that **zero fictional demo records** exist in the production database (`is_demo = 0`, `ALLOW_DEMO_MODE=false`, `NODE_ENV=production`).
- Owner authorization notes on customer/parts/service data to import:
  `_____________________________________________________________________________`

---

## 5. Backup & Recovery Verification

- `[ ]` Automatic daily backup schedule configured in `/settings` (`is_enabled = 1`, `PKT` schedule hour & retention advisory set).
- `[ ]` Initial manual backup created and **Validate** run cleanly (`PRAGMA integrity_check = ok`, `PRAGMA foreign_key_check = 0`, `SHA-256` checksum verified).
- `[ ]` Backup copy downloaded to off-machine storage (external USB drive or secure cloud storage).
- `[ ]` Supervised restore dry-run tested on staging/test copy before live customer launch.

---

## 6. Security Verification

- `[ ]` Dedicated individual logins created for all staff with 10+ character mixed-case/digit/symbol passwords (no shared logins, no `.demo` accounts).
- `[ ]` Server-side RBAC verified: Mechanics cannot access `/invoices`, `/reports`, `/imports`, `/pilot`, `/team`, or mechanic reassignment; Cashiers cannot edit repair diagnostics or settings.
- `[ ]` HTTPS enabled at reverse proxy with `COOKIE_SECURE=true`, `SESSION_SECRET` / `PUBLIC_TOKEN_SECRET` set securely outside Git, and `/api/health` + `/api/ready` probes passing.
- `[ ]` Production Activation Gate (`/pilot`) shows all 10 blocking prerequisites **Passed**.

---

## 7. Known Limitations Acknowledged

1. **Single-Instance Node.js + Local Disk SQLite:** Must run on a single persistent-disk Node.js host (`>= 22.13.0`), never multi-instance serverless containers without shared single-writer SQLite disk.
2. **Manual Click-to-Chat WhatsApp (`wa.me`):** Staff review and press Send inside WhatsApp Web/Desktop; GarageFlow does not claim automatic unattended WhatsApp API delivery.
3. **CSV Format for Migration:** Existing Excel workbooks must be saved as `.csv` (UTF-8) before uploading into `/imports`.
4. **Estimated Gross Margin vs Net Profit:** Reports show Collected Cash, Invoiced Revenue, Parts COGS, and Estimated Gross Margin excluding workshop rent, salaries, and electricity bills.
5. **No Parallel Measured Claims Yet:** Time savings or financial improvements cannot be claimed until the parallel register pilot log (`/pilot`) is recorded and reviewed with real workshop jobs.

---

## 8. Owner Comments & Requested Adjustments

```
________________________________________________________________________________

________________________________________________________________________________

________________________________________________________________________________
```

---

## 9. Final Owner Acceptance & Go-Live Authorization

- **Owner Decision:**
  - `[ ]` **Approved for Controlled Parallel Pilot** (run alongside paper register using `/pilot` reconciliation log)
  - `[ ]` **Approved for Full Daily Production Use** (requires all 10 blocking Activation Gate checks passed in `/pilot`)
  - `[ ]` **Hold — Revisions Needed Before Live Entry**

- **Workshop Owner Full Name:** `______________________________________`
- **Signature:** `______________________________________`
- **Date (`Asia/Karachi`):** `____ / ____ / 202__`
