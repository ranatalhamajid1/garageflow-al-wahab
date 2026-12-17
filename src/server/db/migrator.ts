import type { DatabaseDriver } from './driver.js';
import { migration001InitialSchema, type Migration } from './migrations/001_initial_schema.js';
import { migration002PilotHardening } from './migrations/002_pilot_hardening.js';
import { migration003AlWahabDigitization } from './migrations/003_al_wahab_digitization.js';
import { migration004PilotActivation } from './migrations/004_pilot_activation.js';

export const MIGRATIONS: Migration[] = [
  migration001InitialSchema,
  migration002PilotHardening,
  migration003AlWahabDigitization,
  migration004PilotActivation,
];
export const EXPECTED_MIGRATION_IDS = MIGRATIONS.map((m) => m.id);

export function runMigrations(db: DatabaseDriver): string[] {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const appliedRows = db.all<{ id: string }>('SELECT id FROM schema_migrations');
  const appliedIds = new Set(appliedRows.map((row) => row.id));
  const newlyApplied: string[] = [];

  for (const migration of MIGRATIONS) {
    if (appliedIds.has(migration.id)) {
      continue;
    }
    db.transaction(() => {
      migration.up(db);
      db.run('INSERT INTO schema_migrations (id, name) VALUES (?, ?)', [
        migration.id,
        migration.name,
      ]);
    });
    newlyApplied.push(`${migration.id}_${migration.name}`);
  }

  return newlyApplied;
}

export function getMigrationStatus(db: DatabaseDriver): {
  applied: string[];
  pending: string[];
  unknown: string[];
  latestVersion: string | null;
  isReady: boolean;
} {
  const tableRow = db.get<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'`
  );
  if (!tableRow) {
    return {
      applied: [],
      pending: [...EXPECTED_MIGRATION_IDS],
      unknown: [],
      latestVersion: null,
      isReady: false,
    };
  }

  const rows = db.all<{ id: string }>('SELECT id FROM schema_migrations ORDER BY id ASC');
  const applied = rows.map((r) => r.id);
  const appliedSet = new Set(applied);
  const expectedSet = new Set(EXPECTED_MIGRATION_IDS);

  const pending = EXPECTED_MIGRATION_IDS.filter((id) => !appliedSet.has(id));
  const unknown = applied.filter((id) => !expectedSet.has(id));

  return {
    applied,
    pending,
    unknown,
    latestVersion: applied.length > 0 ? applied[applied.length - 1] : null,
    isReady: pending.length === 0 && unknown.length === 0,
  };
}
