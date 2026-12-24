import dotenv from 'dotenv';
import { startAutomationScheduler, type SchedulerHandle } from './automation/scheduler.js';
import { createApp } from './app.js';
import {
  getAutomationIntervalMs,
  getBackupCheckIntervalMs,
  getDatabasePath,
  isDemoModeAllowed,
  isHostedDemo,
  isProduction,
} from './config.js';
import { NodeSqliteDriver } from './db/driver.js';
import { createHostedDemo } from './demo/hostedDemo.js';
import { runMigrations } from './db/migrator.js';
import { ensureDemoSeeded } from './db/seed.js';
import { logger } from './logger.js';
import { createWorkshopRepo } from './repositories/workshopRepo.js';

dotenv.config();

async function main() {
  const port = Number.parseInt(process.env.PORT || '4000', 10);

  if (isHostedDemo()) {
    const demo = await createHostedDemo();
    const server = demo.app.listen(port, () => logger.info('hosted_demo_started', { port }));
    const stop = () => server.close(() => { demo.close(); process.exit(0); });
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    return;
  }

  const dbPath = getDatabasePath();
  const intervalMs = getAutomationIntervalMs();
  const backupIntervalMs = getBackupCheckIntervalMs();

  const db = new NodeSqliteDriver(dbPath);
  const newlyApplied = runMigrations(db);
  if (newlyApplied.length > 0) {
    logger.info('migrations_applied', { newlyApplied });
  }

  if (isDemoModeAllowed()) {
    await ensureDemoSeeded(db);
  }

  let scheduler: SchedulerHandle | null = null;
  const workshop = createWorkshopRepo(db).getFirstWorkshop();

  const app = createApp(db, {
    backupOptions: {
      onPauseSchedulers: () => scheduler?.pause(),
      onResumeSchedulers: () => scheduler?.resume(),
    },
  });

  scheduler = startAutomationScheduler(
    db,
    workshop?.id ?? null,
    intervalMs,
    backupIntervalMs,
    {
      onPauseSchedulers: () => scheduler?.pause(),
      onResumeSchedulers: () => scheduler?.resume(),
    }
  );

  const server = app.listen(Number.isFinite(port) ? port : 4000, () => {
    logger.info('garageflow_started', {
      port: Number.isFinite(port) ? port : 4000,
      mode: isProduction() ? 'production' : 'development',
      demoModeAllowed: isDemoModeAllowed(),
      workshopConfigured: Boolean(workshop),
    });
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('garageflow_shutting_down', { signal });
    scheduler?.stop();

    const forceTimer = setTimeout(() => {
      try {
        db.checkpointAndClose();
      } finally {
        process.exit(0);
      }
    }, 10000);
    forceTimer.unref();

    server.close(() => {
      clearTimeout(forceTimer);
      db.checkpointAndClose();
      logger.info('garageflow_stopped');
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.error('garageflow_boot_failed', {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
