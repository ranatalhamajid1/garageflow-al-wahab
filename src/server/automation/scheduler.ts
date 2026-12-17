import type { BackupServiceOptions } from '../backup/backupService.js';
import { createBackupService } from '../backup/backupService.js';
import type { DatabaseDriver } from '../db/driver.js';
import { logger } from '../logger.js';
import { createAuthRepo } from '../repositories/authRepo.js';
import { createWorkshopRepo } from '../repositories/workshopRepo.js';
import { createAutomationEngine } from './engine.js';
import { acquireSchedulerLock, releaseSchedulerLock } from './locks.js';

export interface SchedulerHandle {
  stop: () => void;
  pause: () => void;
  resume: () => void;
}

export function startAutomationScheduler(
  db: DatabaseDriver,
  initialWorkshopId: number | null,
  intervalMs: number,
  backupIntervalMs = 900000,
  backupOptions: BackupServiceOptions = {}
): SchedulerHandle {
  const engine = createAutomationEngine(db);
  const authRepo = createAuthRepo(db);
  const workshopRepo = createWorkshopRepo(db);
  const backupService = createBackupService(db, backupOptions);
  const workerId = `worker-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;

  let running = false;
  let paused = false;
  let lastBackupCheckMs = 0;

  const tick = async (source: 'startup_catchup' | 'scheduler') => {
    if (running || paused || db.isWriteLocked()) {
      return;
    }

    const workshopId = initialWorkshopId ?? workshopRepo.getFirstWorkshop()?.id ?? null;
    if (!workshopId) {
      return;
    }

    if (!acquireSchedulerLock(db, 'automation_tick', workerId, Math.max(60000, intervalMs))) {
      return;
    }

    running = true;
    try {
      const now = new Date();
      await engine.runAllEnabled(workshopId, source, now);
      authRepo.purgeExpiredSessions();

      if (source === 'startup_catchup' || Date.now() - lastBackupCheckMs >= backupIntervalMs) {
        lastBackupCheckMs = Date.now();
        await backupService.runScheduledBackupIfDue(workshopId, now);
      }
    } catch (error) {
      logger.error('scheduler_tick_failed', {
        source,
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      releaseSchedulerLock(db, 'automation_tick', workerId);
      running = false;
    }
  };

  void tick('startup_catchup');

  const timer = setInterval(() => {
    void tick('scheduler');
  }, Math.max(15000, intervalMs));
  timer.unref();

  return {
    stop() {
      clearInterval(timer);
    },
    pause() {
      paused = true;
    },
    resume() {
      paused = false;
    },
  };
}
