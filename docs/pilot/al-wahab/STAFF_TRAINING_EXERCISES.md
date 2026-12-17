# Al Wahab Workshop — Practical Staff Training Exercises & Role Verification

Run these supervised exercises in a **Staging / Training database** (never inside the clean production database before go-live) to verify that every staff member can perform daily duties confidently with their actual role login.

---

## Exercise 1: Owner / Manager (`owner`)

1. Sign in with your individual Owner account (`10+` character password).
2. Open **Settings (`/settings`)**:
   - Confirm official trade name, Multan physical address, Google Maps link, primary telephone, WhatsApp contact, operating hours, weekly holiday(s), tax rate, and motorcycle support toggle.
   - Toggle **Business info verified by owner** only when every line reflects real Al Wahab Workshop policy.
3. Open **Database Backup & Recovery (`/settings`)**:
   - Enable automatic daily backup (`02:00 PKT`), click **Create Backup Now**, click **Validate** (confirm SHA-256 checksum & `integrity=ok`), and test **Download** off-machine.
4. Open **Team (`/team`)**:
   - Confirm individual accounts for Service Advisor, Mechanic(s), and Cashier exist and verify one role change/suspension check.
5. Open **Pilot & Go-Live (`/pilot`)**:
   - Inspect the 11-point **Production Activation Gate**, triage a sample **Staff Feedback** item to `resolved`, log a sample **Parallel Register Reconciliation** entry, and preview **Sanitized Diagnostics JSON** (confirming zero customer phone numbers, emails, or names appear).

---

## Exercise 2: Service Advisor / Reception (`service_advisor`)

1. Sign in as Service Advisor.
2. Search for an existing customer phone number; then use **Walk-In Intake** on Overview to register a training customer + vehicle + open job card.
3. Schedule a follow-up appointment in **Appointments (`/appointments`)** and attempt a duplicate booking on the same mechanic slot to observe automatic conflict blocking (`409`).
4. Open a Job Card (`/job-cards/:id`), add 1 labour item and 1 spare part, generate a Repair Estimate, copy the public Customer Approval link (`/estimate/:token`), open it in a private browser tab without signing in, and approve it.
5. Confirm that **Pilot & Go-Live (`/pilot`)**, **Import Center (`/imports`)**, and **Database Backup & Recovery** are not accessible (RBAC restriction check).

---

## Exercise 3: Mechanic / Technician (`mechanic`)

1. Sign in as Mechanic.
2. On Overview (`/`), confirm **My Assigned Repair Jobs** lists only your assigned bay work.
3. Open an assigned Job Card:
   - Record inspection findings and repair notes.
   - Issue a spare part from inventory (attempt requesting more than stock on hand to verify negative-stock protection).
   - Advance job status from `Inspection` → `In Progress` → `Ready for Collection`.
4. Confirm backend restrictions:
   - Verify **Invoices**, **Reports**, **Import Center**, and **Team** are hidden in navigation, and navigating to `/invoices` or attempting to reassign another mechanic is blocked by the server (`403`).
5. Click **Pilot Feedback** in the sidebar footer and submit a sample shop-floor observation.

---

## Exercise 4: Cashier (`cashier`)

1. Sign in as Cashier.
2. On Overview (`/`), review the **Cashier Billing & Collection Desk**.
3. Open a completed Job Card or **Invoices (`/invoices`)**:
   - Generate an invoice (verify PKR total, discount, and tax math).
   - Collect a **partial payment** (e.g., Cash) and confirm the remaining balance updates accurately.
   - Record the final settlement (e.g., Bank Transfer / IBFT) and print/preview the customer receipt (`/print/invoice/:id`).
4. Confirm backend restrictions: verify Mechanic repair notes, Inventory stock adjustments, Settings, Team, and Backup controls cannot be modified by Cashier.

---

## Staff Training Sign-Off Checklist (Complete In Person)

| Role | Trainee Name | Account Email Created | Exercises Completed | Server RBAC Verified | Trainer Initials & Date |
| --- | --- | --- | --- | --- | --- |
| **Owner / Manager** | `_________________` | `_________________` | `[ ] Yes` | `[ ] Yes` | `___________` |
| **Service Advisor** | `_________________` | `_________________` | `[ ] Yes` | `[ ] Yes` | `___________` |
| **Mechanic (1)** | `_________________` | `_________________` | `[ ] Yes` | `[ ] Yes` | `___________` |
| **Mechanic (2)** | `_________________` | `_________________` | `[ ] Yes` | `[ ] Yes` | `___________` |
| **Cashier** | `_________________` | `_________________` | `[ ] Yes` | `[ ] Yes` | `___________` |
