import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { karachiDateString, karachiHour } from '../../shared/time.js';
import { acquireSchedulerLock, releaseSchedulerLock } from '../automation/locks.js';
import { getBackupDir } from '../config.js';
import type { DatabaseDriver } from '../db/driver.js';
import { EXPECTED_MIGRATION_IDS, getMigrationStatus, runMigrations } from '../db/migrator.js';
import { AppError } from '../errors.js';
import { logger } from '../logger.js';
import { createAuditRepo } from '../repositories/auditRepo.js';

const BACKUP_FILENAME_REGEX = /^garageflow-backup-\d{8}-\d{6}-[a-z0-9_-]+\.db$/i;

const REQUIRED_SCHEMA_TABLES = [
  'workshops',
  'users',
  'customers',
  'vehicles',
  'appointments',
  'job_cards',
  'inventory_items',
  'estimates',
  'invoices',
  'payments',
  'automation_rules',
  'schema_migrations',
];

export interface BackupConfigRow {
  workshop_id: number;
  is_enabled: number;
  schedule_hour_pkt: number;
  retention_days: number;
  last_backup_at: string | null;
  last_status: string | null;
  updated_at: string;
}

export interface BackupLogRow {
  id: number;
  workshop_id: number | null;
  filename: string;
  file_size_bytes: number;
  sha256_checksum: string | null;
  trigger_source: 'manual' | 'scheduled' | 'pre_restore' | 'restore';
  status: 'success' | 'failed' | 'verified' | 'restored' | 'rolled_back';
  integrity_ok: number;
  schema_version: string | null;
  notes: string | null;
  created_by_user_id: number | null;
  created_at: string;
}

export interface BackupValidationResult {
  valid: boolean;
  integrityResult: string;
  foreignKeyIssues: number;
  schemaVersion: string | null;
  missingTables: string[];
  unknownMigrations: string[];
  checksum?: string;
  expectedChecksum?: string | null;
  checksumMatches?: boolean | null;
  error?: string;
}

export interface BackupFileInfo {
  filename: string;
  fileSizeBytes: number;
  sha256Checksum: string | null;
  createdAt: string;
  ageDays: number;
  beyondRetention: boolean;
  triggerSource: string | null;
  status: string | null;
  integrityOk: boolean | null;
  schemaVersion: string | null;
}

export interface BackupServiceOptions {
  backupDir?: string;
  onPauseSchedulers?: () => void;
  onResumeSchedulers?: () => void;
}

function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  const buf = fs.readFileSync(filePath);
  hash.update(buf);
  return hash.digest('hex');
}

function removeWalSidecars(dbPath: string): void {
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = `${dbPath}${suffix}`;
    if (fs.existsSync(sidecar)) {
      fs.unlinkSync(sidecar);
    }
  }
}

export function createBackupService(db: DatabaseDriver, options: BackupServiceOptions = {}) {
  const auditRepo = createAuditRepo(db);

  function resolveBackupDir(): string {
    if (options.backupDir) {
      return path.resolve(options.backupDir);
    }
    return getBackupDir();
  }

  function sanitizeFilename(raw: string): string {
    const clean = path.basename(raw.trim());
    if (!BACKUP_FILENAME_REGEX.test(clean)) {
      throw new AppError(400, 'INVALID_BACKUP_FILENAME', 'Invalid backup filename.');
    }
    return clean;
  }

  function resolveBackupPath(filename: string): string {
    const clean = sanitizeFilename(filename);
    const dir = resolveBackupDir();
    const resolved = path.resolve(dir, clean);
    if (!resolved.startsWith(`${dir}${path.sep}`) && resolved !== dir) {
      throw new AppError(400, 'INVALID_BACKUP_PATH', 'Backup path traversal rejected.');
    }
    return resolved;
  }

  function makeFilename(tag: string): string {
    const d = new Date();
    const stamp = [
      d.getUTCFullYear(),
      String(d.getUTCMonth() + 1).padStart(2, '0'),
      String(d.getUTCDate()).padStart(2, '0'),
      '-',
      String(d.getUTCHours()).padStart(2, '0'),
      String(d.getUTCMinutes()).padStart(2, '0'),
      String(d.getUTCSeconds()).padStart(2, '0'),
    ].join('');
    const suffix = crypto.randomBytes(2).toString('hex');
    const safeTag = tag.replace(/[^a-z0-9_-]/gi, '').toLowerCase() || 'manual';
    return `garageflow-backup-${stamp}-${safeTag}-${suffix}.db`;
  }

  function validateBackupFile(filePath: string): BackupValidationResult {
    if (!fs.existsSync(filePath)) {
      return {
        valid: false,
        integrityResult: 'file_missing',
        foreignKeyIssues: 0,
        schemaVersion: null,
        missingTables: [...REQUIRED_SCHEMA_TABLES],
        unknownMigrations: [],
        error: 'Backup file does not exist.',
      };
    }

    const stat = fs.statSync(filePath);
    if (stat.size < 4096) {
      return {
        valid: false,
        integrityResult: 'invalid_size',
        foreignKeyIssues: 0,
        schemaVersion: null,
        missingTables: [...REQUIRED_SCHEMA_TABLES],
        unknownMigrations: [],
        error: 'Backup file is empty or truncated.',
      };
    }

    let handle: DatabaseSync | null = null;
    try {
      handle = new DatabaseSync(filePath, { readOnly: true });
      const integrityRows = handle.prepare('PRAGMA integrity_check;').all() as Array<{
        integrity_check?: string;
      }>;
      const integrityResult =
        integrityRows.map((r) => r.integrity_check ?? '').join('; ') || 'unknown';
      const fkRows = handle.prepare('PRAGMA foreign_key_check;').all();

      const tableRows = handle
        .prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`)
        .all() as Array<{ name: string }>;
      const tableSet = new Set(tableRows.map((r) => r.name));
      const missingTables = REQUIRED_SCHEMA_TABLES.filter((t) => !tableSet.has(t));

      let appliedMigrations: string[] = [];
      if (tableSet.has('schema_migrations')) {
        const migRows = handle
          .prepare('SELECT id FROM schema_migrations ORDER BY id ASC')
          .all() as Array<{ id: string }>;
        appliedMigrations = migRows.map((r) => r.id);
      }

      const expectedSet = new Set(EXPECTED_MIGRATION_IDS);
      const unknownMigrations = appliedMigrations.filter((id) => !expectedSet.has(id));
      const schemaVersion =
        appliedMigrations.length > 0 ? appliedMigrations[appliedMigrations.length - 1] : null;

      const valid =
        integrityResult.toLowerCase() === 'ok' &&
        fkRows.length === 0 &&
        missingTables.length === 0 &&
        unknownMigrations.length === 0 &&
        appliedMigrations.length > 0;

      return {
        valid,
        integrityResult,
        foreignKeyIssues: fkRows.length,
        schemaVersion,
        missingTables,
        unknownMigrations,
        error: valid ? undefined : 'Backup integrity or schema verification failed.',
      };
    } catch (err) {
      return {
        valid: false,
        integrityResult: 'corrupt_or_unreadable',
        foreignKeyIssues: 0,
        schemaVersion: null,
        missingTables: [...REQUIRED_SCHEMA_TABLES],
        unknownMigrations: [],
        error: err instanceof Error ? err.message : 'Unable to read SQLite backup file.',
      };
    } finally {
      try {
        handle?.close();
      } catch {
        // Ignore close error on broken handle
      }
    }
  }

  function getConfig(workshopId: number): BackupConfigRow {
    db.run(
      `INSERT OR IGNORE INTO backup_configs (workshop_id, is_enabled, schedule_hour_pkt, retention_days)
       VALUES (?, 1, 2, 30)`,
      [workshopId]
    );
    return db.get<BackupConfigRow>('SELECT * FROM backup_configs WHERE workshop_id = ?', [
      workshopId,
    ])!;
  }

  return {
    getBackupDirPath: resolveBackupDir,

    getConfig,

    updateConfig(
      workshopId: number,
      input: Partial<{
        is_enabled: boolean;
        schedule_hour_pkt: number;
        retention_days: number;
      }>
    ): BackupConfigRow {
      const current = getConfig(workshopId);
      const nextEnabled =
        input.is_enabled === undefined ? current.is_enabled : input.is_enabled ? 1 : 0;
      const nextHour = input.schedule_hour_pkt ?? current.schedule_hour_pkt;
      const nextRetention = input.retention_days ?? current.retention_days;

      db.run(
        `UPDATE backup_configs
         SET is_enabled = ?, schedule_hour_pkt = ?, retention_days = ?, updated_at = datetime('now')
         WHERE workshop_id = ?`,
        [nextEnabled, nextHour, nextRetention, workshopId]
      );
      return getConfig(workshopId);
    },

    validateFile(filename: string): { filename: string; validation: BackupValidationResult } {
      const clean = sanitizeFilename(filename);
      const target = resolveBackupPath(clean);
      if (!fs.existsSync(target)) {
        throw new AppError(404, 'BACKUP_NOT_FOUND', 'Backup file not found.');
      }
      const validation = validateBackupFile(target);
      const actualChecksum = sha256File(target);
      const logRow = db.get<{ sha256_checksum: string | null }>(
        `SELECT sha256_checksum FROM backup_logs
         WHERE filename = ? AND sha256_checksum IS NOT NULL
         ORDER BY id DESC LIMIT 1`,
        [clean]
      );
      const expectedChecksum = logRow?.sha256_checksum ?? null;
      const checksumMatches =
        expectedChecksum !== null ? actualChecksum === expectedChecksum : null;

      validation.checksum = actualChecksum;
      validation.expectedChecksum = expectedChecksum;
      validation.checksumMatches = checksumMatches;

      if (checksumMatches === false) {
        validation.valid = false;
        validation.error =
          'SHA-256 checksum mismatch: backup file may have been altered or corrupted.';
      }
      return { filename: clean, validation };
    },

    getDownloadPath(filename: string): { filename: string; fullPath: string } {
      const clean = sanitizeFilename(filename);
      const fullPath = resolveBackupPath(clean);
      if (!fs.existsSync(fullPath)) {
        throw new AppError(404, 'BACKUP_NOT_FOUND', 'Backup file not found.');
      }
      return { filename: clean, fullPath };
    },

    async createBackup(
      workshopId: number,
      triggerSource: 'manual' | 'scheduled' | 'pre_restore',
      actor?: { userId?: number | null; actorName?: string }
    ): Promise<{ backup: BackupLogRow; validation: BackupValidationResult }> {
      const dir = resolveBackupDir();
      fs.mkdirSync(dir, { recursive: true });
      const filename = makeFilename(triggerSource);
      const fullPath = path.join(dir, filename);

      try {
        await db.backupTo(fullPath);
        const stats = fs.statSync(fullPath);
        const checksum = sha256File(fullPath);
        const validation = validateBackupFile(fullPath);

        if (!validation.valid) {
          throw new AppError(
            500,
            'BACKUP_VALIDATION_FAILED',
            validation.error || 'Created backup failed integrity check.'
          );
        }

        const logRes = db.run(
          `INSERT INTO backup_logs (
            workshop_id, filename, file_size_bytes, sha256_checksum,
            trigger_source, status, integrity_ok, schema_version, notes, created_by_user_id
          ) VALUES (?, ?, ?, ?, ?, 'success', 1, ?, ?, ?)`,
          [
            workshopId,
            filename,
            stats.size,
            checksum,
            triggerSource,
            validation.schemaVersion,
            `Integrity ${validation.integrityResult}; FK issues: ${validation.foreignKeyIssues}`,
            actor?.userId ?? null,
          ]
        );

        if (triggerSource !== 'pre_restore') {
          db.run(
            `INSERT INTO backup_configs (workshop_id, is_enabled, schedule_hour_pkt, retention_days, last_backup_at, last_status)
             VALUES (?, 1, 2, 30, ?, 'success')
             ON CONFLICT(workshop_id) DO UPDATE SET
               last_backup_at = excluded.last_backup_at,
               last_status = 'success',
               updated_at = datetime('now')`,
            [workshopId, new Date().toISOString()]
          );
        }

        const logRow = db.get<BackupLogRow>('SELECT * FROM backup_logs WHERE id = ?', [
          Number(logRes.lastInsertRowid),
        ])!;

        if (actor?.actorName) {
          auditRepo.log({
            workshopId,
            userId: actor.userId ?? null,
            actorName: actor.actorName,
            action: 'backup.created',
            entityType: 'backup',
            entityId: logRow.id,
            details: { filename, triggerSource, sizeBytes: stats.size },
          });
        }

        logger.info('backup_created', {
          workshopId,
          filename,
          triggerSource,
          sizeBytes: stats.size,
        });

        return { backup: logRow, validation };
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Backup creation failed';
        try {
          db.run(
            `INSERT INTO backup_logs (
              workshop_id, filename, file_size_bytes, trigger_source,
              status, integrity_ok, notes, created_by_user_id
            ) VALUES (?, ?, 0, ?, 'failed', 0, ?, ?)`,
            [workshopId, filename, triggerSource, errMsg, actor?.userId ?? null]
          );
          if (triggerSource !== 'pre_restore') {
            db.run(
              `UPDATE backup_configs SET last_status = 'failed', updated_at = datetime('now') WHERE workshop_id = ?`,
              [workshopId]
            );
          }
        } catch {
          // Ignore secondary failure while logging error
        }
        throw err;
      }
    },

    listBackups(workshopId: number): {
      config: BackupConfigRow;
      backups: BackupFileInfo[];
      logs: BackupLogRow[];
    } {
      const config = getConfig(workshopId);
      const dir = resolveBackupDir();
      const logs = db.all<BackupLogRow>(
        'SELECT * FROM backup_logs WHERE workshop_id = ? ORDER BY created_at DESC, id DESC LIMIT 50',
        [workshopId]
      );

      const logByFile = new Map<string, BackupLogRow>();
      for (const l of logs) {
        if (!logByFile.has(l.filename)) {
          logByFile.set(l.filename, l);
        }
      }

      const backups: BackupFileInfo[] = [];
      if (fs.existsSync(dir)) {
        const files = fs
          .readdirSync(dir)
          .filter((f) => BACKUP_FILENAME_REGEX.test(f));

        for (const filename of files) {
          const full = path.join(dir, filename);
          const stat = fs.statSync(full);
          if (!stat.isFile()) continue;
          const logged = logByFile.get(filename);
          const ageDays = Math.floor((Date.now() - stat.mtimeMs) / (24 * 60 * 60 * 1000));
          backups.push({
            filename,
            fileSizeBytes: stat.size,
            sha256Checksum: logged?.sha256_checksum ?? null,
            createdAt: logged?.created_at ?? stat.mtime.toISOString(),
            ageDays,
            beyondRetention: ageDays > config.retention_days,
            triggerSource: logged?.trigger_source ?? null,
            status: logged?.status ?? null,
            integrityOk: logged ? logged.integrity_ok === 1 : null,
            schemaVersion: logged?.schema_version ?? null,
          });
        }
      }

      backups.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      return { config, backups, logs };
    },

    async restoreBackup(
      workshopId: number,
      filename: string,
      confirmationText: string,
      actor: { userId: number; actorName: string }
    ): Promise<{
      ok: true;
      restoredFilename: string;
      preRestoreFilename: string;
      integrity: { ok: boolean; integrityResult: string; foreignKeyIssues: number };
      schemaVersion: string | null;
    }> {
      if (confirmationText.trim() !== 'RESTORE') {
        throw new AppError(
          400,
          'CONFIRMATION_REQUIRED',
          'Type exact word RESTORE to confirm database restoration.'
        );
      }
      if (db.databasePath === ':memory:') {
        throw new AppError(
          400,
          'IN_MEMORY_RESTORE_UNSUPPORTED',
          'Restore is only supported for file-backed SQLite databases.'
        );
      }

      const cleanFilename = sanitizeFilename(filename);
      const targetPath = resolveBackupPath(cleanFilename);
      if (!fs.existsSync(targetPath)) {
        throw new AppError(404, 'BACKUP_NOT_FOUND', 'Selected backup file was not found.');
      }

      // Step 1: Validate target backup integrity, SHA-256 checksum & schema BEFORE touching live DB
      const targetValidation = this.validateFile(cleanFilename).validation;
      if (!targetValidation.valid) {
        throw new AppError(
          400,
          'BACKUP_INVALID',
          targetValidation.error ||
            `Selected backup failed validation (integrity=${targetValidation.integrityResult}).`
        );
      }

      return db.withWriteLock(async () => {
        options.onPauseSchedulers?.();

        let preRestorePath = '';
        let preRestoreFilename = '';

        try {
          // Step 2-3: Preserve existing DB via mandatory pre-restore backup
          const pre = await this.createBackup(workshopId, 'pre_restore', actor);
          preRestoreFilename = pre.backup.filename;
          preRestorePath = resolveBackupPath(preRestoreFilename);

          const liveDbPath = path.resolve(db.databasePath);

          // Step 4-5: Close live DB cleanly, remove WAL/SHM sidecars, copy backup file
          db.closeForRestore();
          try {
            removeWalSidecars(liveDbPath);
            fs.copyFileSync(targetPath, liveDbPath);

            // Step 6-8: Reopen, run integrity check, verify/apply forward schema compatibility
            db.reopen();
            const integrity = db.checkIntegrity();
            if (!integrity.ok) {
              throw new Error(
                `Post-restore integrity check failed: ${integrity.integrityResult} (FK issues: ${integrity.foreignKeyIssues})`
              );
            }

            const migStatus = getMigrationStatus(db);
            if (migStatus.unknown.length > 0) {
              throw new Error(
                `Restored database contains unknown future migrations: ${migStatus.unknown.join(', ')}`
              );
            }
            if (migStatus.pending.length > 0) {
              runMigrations(db);
            }
            const finalMigStatus = getMigrationStatus(db);

            // Log successful restore
            db.run(
              `INSERT INTO backup_logs (
                workshop_id, filename, file_size_bytes, sha256_checksum,
                trigger_source, status, integrity_ok, schema_version, notes, created_by_user_id
              ) VALUES (?, ?, ?, ?, 'restore', 'restored', 1, ?, ?, ?)`,
              [
                workshopId,
                cleanFilename,
                fs.statSync(targetPath).size,
                sha256File(targetPath),
                finalMigStatus.latestVersion,
                `Restored cleanly. Pre-restore backup: ${preRestoreFilename}`,
                actor.userId,
              ]
            );

            auditRepo.log({
              workshopId,
              userId: actor.userId,
              actorName: actor.actorName,
              action: 'backup.restored',
              entityType: 'backup',
              details: { restoredFilename: cleanFilename, preRestoreFilename },
            });

            logger.info('backup_restored', {
              workshopId,
              restoredFilename: cleanFilename,
              preRestoreFilename,
            });

            return {
              ok: true as const,
              restoredFilename: cleanFilename,
              preRestoreFilename,
              integrity,
              schemaVersion: finalMigStatus.latestVersion,
            };
          } catch (restoreErr) {
            // Step 9: Recovery path — rollback to pre-restore backup immediately
            logger.error('backup_restore_failed_rolling_back', {
              error: restoreErr instanceof Error ? restoreErr.message : 'Restore failed',
              restoredFilename: cleanFilename,
              preRestoreFilename,
            });

            db.closeForRestore();
            removeWalSidecars(liveDbPath);
            if (preRestorePath && fs.existsSync(preRestorePath)) {
              fs.copyFileSync(preRestorePath, liveDbPath);
            }
            db.reopen();
            const recoveredIntegrity = db.checkIntegrity();
            db.run(
              `INSERT INTO backup_logs (
                workshop_id, filename, file_size_bytes,
                trigger_source, status, integrity_ok, notes, created_by_user_id
              ) VALUES (?, ?, 0, 'restore', 'rolled_back', ?, ?, ?)`,
              [
                workshopId,
                cleanFilename,
                recoveredIntegrity.ok ? 1 : 0,
                `Restore failed (${restoreErr instanceof Error ? restoreErr.message : 'unknown error'}); safely rolled back to ${preRestoreFilename}.`,
                actor.userId,
              ]
            );

            throw new AppError(
              500,
              'RESTORE_ROLLED_BACK',
              `Restore failed integrity verification and was safely rolled back using ${preRestoreFilename}. Live workshop data was preserved.`
            );
          }
        } finally {
          options.onResumeSchedulers?.();
        }
      });
    },

    async runScheduledBackupIfDue(workshopId: number, now: Date = new Date()): Promise<boolean> {
      const config = getConfig(workshopId);
      if (config.is_enabled !== 1) {
        return false;
      }

      const currentPktHour = karachiHour(now);
      if (currentPktHour < config.schedule_hour_pkt) {
        return false;
      }

      const todayPkt = karachiDateString(now);
      if (config.last_backup_at) {
        const lastDatePkt = karachiDateString(new Date(config.last_backup_at));
        if (lastDatePkt === todayPkt && config.last_status === 'success') {
          return false;
        }
      }

      const ownerId = `backup-${process.pid}`;
      if (!acquireSchedulerLock(db, 'daily_backup', ownerId, 10 * 60 * 1000)) {
        return false;
      }

      try {
        // Re-check after lock acquisition
        const freshConfig = getConfig(workshopId);
        if (freshConfig.last_backup_at) {
          const lastDatePkt = karachiDateString(new Date(freshConfig.last_backup_at));
          if (lastDatePkt === todayPkt && freshConfig.last_status === 'success') {
            return false;
          }
        }
        await this.createBackup(workshopId, 'scheduled');
        return true;
      } finally {
        releaseSchedulerLock(db, 'daily_backup', ownerId);
      }
    },
  };
}
