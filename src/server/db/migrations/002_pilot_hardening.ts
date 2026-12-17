import { hashToken } from '../../crypto.js';
import type { DatabaseDriver } from '../driver.js';
import type { Migration } from './001_initial_schema.js';

const DEFAULT_OPERATING_HOURS_JSON = JSON.stringify({
  monday: { open: '09:00', close: '19:00' },
  tuesday: { open: '09:00', close: '19:00' },
  wednesday: { open: '09:00', close: '19:00' },
  thursday: { open: '09:00', close: '19:00' },
  friday: { open: '09:00', close: '19:00' },
  saturday: { open: '09:00', close: '19:00' },
  sunday: { open: '09:00', close: '19:00' },
});

function hasColumn(db: DatabaseDriver, table: string, column: string): boolean {
  const cols = db.all<{ name: string }>(`PRAGMA table_info(${table})`);
  return cols.some((c) => c.name === column);
}

export const migration002PilotHardening: Migration = {
  id: '002',
  name: 'pilot_hardening',
  up(db: DatabaseDriver) {
    const workshopAlterColumns: Array<[string, string]> = [
      ['logo_data_url', 'TEXT'],
      ['operating_hours_json', `TEXT NOT NULL DEFAULT '${DEFAULT_OPERATING_HOURS_JSON}'`],
      ['weekly_holidays_json', `TEXT NOT NULL DEFAULT '["sunday"]'`],
      ['appointment_slot_minutes', 'INTEGER NOT NULL DEFAULT 60 CHECK (appointment_slot_minutes >= 15 AND appointment_slot_minutes <= 480)'],
      ['max_concurrent_bookings', 'INTEGER NOT NULL DEFAULT 3 CHECK (max_concurrent_bookings >= 1 AND max_concurrent_bookings <= 50)'],
      ['job_next_number', 'INTEGER NOT NULL DEFAULT 1 CHECK (job_next_number >= 1)'],
      ['invoice_next_number', 'INTEGER NOT NULL DEFAULT 1 CHECK (invoice_next_number >= 1)'],
      ['estimate_next_number', 'INTEGER NOT NULL DEFAULT 1 CHECK (estimate_next_number >= 1)'],
      ['onboarding_completed', 'INTEGER NOT NULL DEFAULT 0 CHECK (onboarding_completed IN (0, 1))'],
    ];

    for (const [col, def] of workshopAlterColumns) {
      if (!hasColumn(db, 'workshops', col)) {
        db.exec(`ALTER TABLE workshops ADD COLUMN ${col} ${def};`);
      }
    }

    if (!hasColumn(db, 'estimates', 'approval_token_hash')) {
      db.exec('ALTER TABLE estimates ADD COLUMN approval_token_hash TEXT;');
    }

    // Backfill approval_token_hash for any pre-existing estimates
    const existingEstimates = db.all<{ id: number; approval_token: string }>(
      'SELECT id, approval_token FROM estimates WHERE approval_token_hash IS NULL'
    );
    for (const row of existingEstimates) {
      if (row.approval_token) {
        db.run('UPDATE estimates SET approval_token_hash = ? WHERE id = ?', [
          hashToken(row.approval_token),
          row.id,
        ]);
      }
    }

    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_estimates_token_hash ON estimates(approval_token_hash);

      CREATE TABLE IF NOT EXISTS backup_configs (
        workshop_id INTEGER PRIMARY KEY REFERENCES workshops(id) ON DELETE CASCADE,
        is_enabled INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0, 1)),
        schedule_hour_pkt INTEGER NOT NULL DEFAULT 2 CHECK (schedule_hour_pkt >= 0 AND schedule_hour_pkt <= 23),
        retention_days INTEGER NOT NULL DEFAULT 30 CHECK (retention_days >= 1 AND retention_days <= 3650),
        last_backup_at TEXT,
        last_status TEXT,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS backup_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workshop_id INTEGER REFERENCES workshops(id) ON DELETE SET NULL,
        filename TEXT NOT NULL,
        file_size_bytes INTEGER NOT NULL DEFAULT 0,
        sha256_checksum TEXT,
        trigger_source TEXT NOT NULL CHECK (trigger_source IN ('manual', 'scheduled', 'pre_restore', 'restore')),
        status TEXT NOT NULL CHECK (status IN ('success', 'failed', 'verified', 'restored', 'rolled_back')),
        integrity_ok INTEGER NOT NULL DEFAULT 0 CHECK (integrity_ok IN (0, 1)),
        schema_version TEXT,
        notes TEXT,
        created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS scheduler_locks (
        lock_key TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        acquired_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_backup_logs_workshop ON backup_logs(workshop_id, created_at);
    `);

    // Ensure any pre-existing workshop has a backup config and marks demo workshops onboarded
    db.exec(`
      INSERT OR IGNORE INTO backup_configs (workshop_id, is_enabled, schedule_hour_pkt, retention_days)
      SELECT id, 1, 2, 30 FROM workshops;

      UPDATE workshops SET onboarding_completed = 1 WHERE onboarding_completed = 0;
    `);
  },
};
