import type { DatabaseDriver } from '../db/driver.js';

/**
 * Acquires a database-backed lease lock so overlapping timers or restarted workers
 * never execute the same scheduled automation or backup concurrently.
 */
export function acquireSchedulerLock(
  db: DatabaseDriver,
  lockKey: string,
  ownerId: string,
  ttlMs: number
): boolean {
  const nowIso = new Date().toISOString();
  const expiresIso = new Date(Date.now() + ttlMs).toISOString();

  return db.transaction(() => {
    const existing = db.get<{ owner_id: string; expires_at: string }>(
      'SELECT owner_id, expires_at FROM scheduler_locks WHERE lock_key = ?',
      [lockKey]
    );
    if (existing && existing.owner_id !== ownerId && existing.expires_at > nowIso) {
      return false;
    }

    db.run(
      `INSERT INTO scheduler_locks (lock_key, owner_id, acquired_at, expires_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(lock_key) DO UPDATE SET
         owner_id = excluded.owner_id,
         acquired_at = excluded.acquired_at,
         expires_at = excluded.expires_at`,
      [lockKey, ownerId, nowIso, expiresIso]
    );
    return true;
  });
}

export function releaseSchedulerLock(
  db: DatabaseDriver,
  lockKey: string,
  ownerId: string
): void {
  try {
    db.run('DELETE FROM scheduler_locks WHERE lock_key = ? AND owner_id = ?', [
      lockKey,
      ownerId,
    ]);
  } catch {
    // Best-effort unlock (e.g. if DB is closing)
  }
}
