import type { DatabaseDriver } from '../driver.js';
import type { Migration } from './001_initial_schema.js';

function hasColumn(db: DatabaseDriver, table: string, column: string): boolean {
  const cols = db.all<{ name: string }>(`PRAGMA table_info(${table})`);
  return cols.some((c) => c.name === column);
}

export const migration003AlWahabDigitization: Migration = {
  id: '003',
  name: 'al_wahab_digitization',
  up(db: DatabaseDriver) {
    const workshopColumns: Array<[string, string]> = [
      ['brand_tagline', `TEXT NOT NULL DEFAULT 'Powered by GarageFlow'`],
      ['ui_language', `TEXT NOT NULL DEFAULT 'en' CHECK (ui_language IN ('en', 'ur'))`],
      ['message_language', `TEXT NOT NULL DEFAULT 'en' CHECK (message_language IN ('en', 'ur'))`],
      ['profile_verified_by_owner', 'INTEGER NOT NULL DEFAULT 0 CHECK (profile_verified_by_owner IN (0, 1))'],
      ['supports_motorcycles', 'INTEGER NOT NULL DEFAULT 0 CHECK (supports_motorcycles IN (0, 1))'],
      ['whatsapp_templates_json', 'TEXT'],
    ];

    for (const [col, def] of workshopColumns) {
      if (!hasColumn(db, 'workshops', col)) {
        db.exec(`ALTER TABLE workshops ADD COLUMN ${col} ${def};`);
      }
    }

    if (!hasColumn(db, 'customers', 'whatsapp_opt_in')) {
      db.exec(
        'ALTER TABLE customers ADD COLUMN whatsapp_opt_in INTEGER NOT NULL DEFAULT 1 CHECK (whatsapp_opt_in IN (0, 1));'
      );
    }

    if (!hasColumn(db, 'services_catalog', 'description')) {
      db.exec('ALTER TABLE services_catalog ADD COLUMN description TEXT;');
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS import_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workshop_id INTEGER NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
        entity_type TEXT NOT NULL CHECK (entity_type IN ('customers', 'vehicles', 'inventory', 'services')),
        filename TEXT NOT NULL,
        total_rows INTEGER NOT NULL DEFAULT 0,
        created_count INTEGER NOT NULL DEFAULT 0,
        skipped_duplicates INTEGER NOT NULL DEFAULT 0,
        error_count INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL CHECK (status IN ('completed', 'failed')),
        summary_json TEXT,
        imported_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_import_logs_workshop ON import_logs(workshop_id, created_at);
    `);
  },
};
