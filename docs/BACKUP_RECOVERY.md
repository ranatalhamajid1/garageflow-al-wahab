# GarageFlow Backup & Recovery Runbook (Phase 11)

GarageFlow stores all operational, customer, inventory, financial, and audit records in a single SQLite database (`DATABASE_PATH`, defaulting to `./data/garageflow.db`) operating in **WAL (`Write-Ahead Logging`)** mode. Because directly copying a live WAL SQLite database can produce corrupted or partial snapshots, GarageFlow exclusively uses **Node.js `node:sqlite`'s native online `backup()` API**.

---

## 1. Backup Architecture

- **Mechanism:** `await backup(db, destinationPath)` via `DatabaseDriver.backupTo()` (`src/server/db/driver.ts`), coordinated by `src/server/backup/backupService.ts`.
- **Naming Convention:** `garageflow-backup-YYYYMMDD-HHMMSS-<source>-<rand>.db` (e.g., `garageflow-backup-20261213-020000-scheduled-a4f1.db`).
- **Location:** `BACKUP_DIR` environment variable (defaults to `./data/backups/` beside `DATABASE_PATH`).
- **Metadata & Integrity:** Every created backup is immediately opened read-only and verified for:
  1. `PRAGMA integrity_check === 'ok'`
  2. `PRAGMA foreign_key_check` returning 0 issues
  3. Presence of all core tables (`workshops`, `users`, `customers`, `vehicles`, `appointments`, `job_cards`, `inventory_items`, `estimates`, `invoices`, `payments`, `automation_rules`, `schema_migrations`)
  4. Schema compatibility (`schema_migrations` contains known migration IDs and no unknown future version)
  5. SHA-256 checksum (`sha256_checksum`), byte size, schema version, and trigger source logged to `backup_logs`.

---

## 2. Automatic Daily Backups & Non-Destructive Retention

- **Configuration (`backup_configs` table):** Managed by Owners in **Settings → Database Backup & Recovery**:
  - **Automatic Daily Backup:** On/Off toggle (`is_enabled`).
  - **Schedule Hour (PKT):** Preferred `Asia/Karachi` hour (`0–23`, default `02:00 PKT`).
  - **Retention Advisory Days:** Default `30` days.
- **Catch-up & Concurrency Guard:** The scheduler (`src/server/automation/scheduler.ts`) checks periodically under a DB-backed lease lock (`scheduler_locks` key `daily_backup`) and triggers one backup per PKT calendar day once the configured hour is reached.
- **Non-Destructive Guarantee:** GarageFlow **never automatically deletes existing backup files**. Files older than the configured retention period are flagged as advisory (`Older than N days`) in Settings so the owner can archive or clean them manually after downloading off-site copies.

---

## 3. Manual Backup, Validation & Download (Owner-Only)

1. Sign in as **Owner** and navigate to **Settings → Database Backup & Recovery**.
2. Click **Create Backup Now** to capture and validate an online snapshot (`POST /api/backups`).
3. Use **Validate** (`POST /api/backups/:filename/validate`) to re-check SQLite integrity and foreign keys on any stored backup.
4. Use **Download** (`GET /api/backups/:filename/download`) regularly to copy backups off the server onto a separate USB drive, local workstation, or encrypted cloud drive.

---

## 4. Safe Restoration Protocol (9-Step Guardrail)

Restoring a backup (`POST /api/backups/:filename/restore`) follows strict safety invariants:

1. **Explicit Confirmation:** User must type `RESTORE` exactly; any other value fails with `400 CONFIRMATION_REQUIRED`.
2. **Pre-Validation:** Target backup file is validated read-only BEFORE pausing writes or touching the live database. Corrupt or incompatible files abort immediately (`400 BACKUP_INVALID`).
3. **Write Lock & Scheduler Pause:** `db.withWriteLock()` blocks concurrent mutating API requests (`503 MAINTENANCE_IN_PROGRESS`) and pauses background automation/backup ticks.
4. **Pre-Restore Safety Snapshot:** A mandatory `pre_restore` online backup of the current live database is created and validated first.
5. **Clean Close & WAL Sidecar Removal:** The live `DatabaseSync` handle is checkpointed (`PRAGMA wal_checkpoint(TRUNCATE)`), closed (`closeForRestore()`), and stale `-wal` / `-shm` sidecar files are removed.
6. **File Swap & Reopen:** The verified backup is copied over `DATABASE_PATH` and reopened (`reopen()`) with WAL and `foreign_keys = ON`.
7. **Post-Restore Integrity Check:** `PRAGMA integrity_check` and `PRAGMA foreign_key_check` run against the newly restored database.
8. **Schema Compatibility & Forward Migration:** `getMigrationStatus(db)` verifies there are no unknown future migrations and automatically applies any safe pending forward migrations if restoring an older compatible schema.
9. **Automatic Rollback on Failure:** If steps 6–8 fail for any reason, GarageFlow closes the failed file, restores `DATABASE_PATH` immediately from the `pre_restore` safety backup, reopens, verifies integrity, logs a `rolled_back` entry in `backup_logs`, and returns `500 RESTORE_ROLLED_BACK` without losing live data.

---

## 5. Offline Disaster Recovery (If Host Cannot Boot)

If the Node.js application cannot start due to a corrupted live database file:

1. Stop the GarageFlow server process cleanly (`systemctl stop garageflow` or Ctrl+C / PM2 stop).
2. Copy the current damaged files (`garageflow.db`, `garageflow.db-wal`, `garageflow.db-shm`) into a quarantine folder for forensic inspection.
3. Verify the latest backup `.db` file in `BACKUP_DIR` using Node.js or `sqlite3`:
   ```powershell
   node -e "const {DatabaseSync}=require('node:sqlite'); const d=new DatabaseSync('./data/backups/<file>.db',{readOnly:true}); console.log(d.prepare('PRAGMA integrity_check').all());"
   ```
4. Copy that verified backup `.db` file to `DATABASE_PATH` (`./data/garageflow.db`), ensure no stale `-wal` or `-shm` files exist alongside it, and start GarageFlow (`npm run db:migrate` followed by `npm start`).
5. Confirm `GET /api/ready` returns HTTP `200` (`"status": "ready"`).
