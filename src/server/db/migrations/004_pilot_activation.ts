import type { DatabaseDriver } from '../driver.js';
import type { Migration } from './001_initial_schema.js';

function hasColumn(db: DatabaseDriver, table: string, column: string): boolean {
  const cols = db.all<{ name: string }>(`PRAGMA table_info(${table})`);
  return cols.some((c) => c.name === column);
}

export const migration004PilotActivation: Migration = {
  id: '004',
  name: 'pilot_activation',
  up(db: DatabaseDriver) {
    const workshopColumns: Array<[string, string]> = [
      ['google_maps_url', 'TEXT'],
      ['whatsapp_phone', 'TEXT'],
      ['pilot_mode_enabled', 'INTEGER NOT NULL DEFAULT 0 CHECK (pilot_mode_enabled IN (0, 1))'],
      ['staff_accounts_approved', 'INTEGER NOT NULL DEFAULT 0 CHECK (staff_accounts_approved IN (0, 1))'],
      ['permissions_verified', 'INTEGER NOT NULL DEFAULT 0 CHECK (permissions_verified IN (0, 1))'],
      ['owner_activation_approved_at', 'TEXT'],
      ['owner_activation_approved_by', 'TEXT'],
    ];

    for (const [col, def] of workshopColumns) {
      if (!hasColumn(db, 'workshops', col)) {
        db.exec(`ALTER TABLE workshops ADD COLUMN ${col} ${def};`);
      }
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS pilot_feedback (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workshop_id INTEGER NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
        submitted_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        submitted_by_name TEXT NOT NULL,
        submitted_by_role TEXT NOT NULL CHECK (submitted_by_role IN ('owner', 'service_advisor', 'mechanic', 'cashier')),
        category TEXT NOT NULL CHECK (category IN ('usability', 'workflow', 'bug', 'data', 'automation', 'suggestion')),
        module_area TEXT NOT NULL,
        severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high')),
        message TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_review', 'resolved', 'deferred')),
        owner_notes TEXT,
        resolved_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        resolved_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_pilot_feedback_workshop_status
        ON pilot_feedback(workshop_id, status, created_at);

      CREATE TABLE IF NOT EXISTS pilot_reconciliation_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workshop_id INTEGER NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
        check_date TEXT NOT NULL,
        area TEXT NOT NULL CHECK (area IN (
          'appointments',
          'job_cards',
          'repair_status',
          'inventory',
          'payments',
          'outstanding_balances',
          'staff_usability',
          'automation_reliability'
        )),
        records_checked INTEGER NOT NULL DEFAULT 0 CHECK (records_checked >= 0),
        mismatches_found INTEGER NOT NULL DEFAULT 0 CHECK (mismatches_found >= 0),
        status TEXT NOT NULL CHECK (status IN ('matched', 'discrepancy_logged', 'resolved')),
        notes TEXT,
        logged_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        logged_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_pilot_reconciliation_workshop_date
        ON pilot_reconciliation_logs(workshop_id, check_date, created_at);
    `);
  },
};
