import { Router } from 'express';
import { z } from 'zod';
import {
  createBackupService,
  type BackupServiceOptions,
} from '../backup/backupService.js';
import type { DatabaseDriver } from '../db/driver.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { parseBody } from '../middleware/validate.js';
import { createAuditRepo } from '../repositories/auditRepo.js';

const backupConfigSchema = z.object({
  is_enabled: z.boolean().optional(),
  schedule_hour_pkt: z.number().int().min(0).max(23).optional(),
  retention_days: z.number().int().min(1).max(3650).optional(),
});

const restoreSchema = z.object({
  confirmation: z.string().trim().min(1).max(30),
});

export function createBackupRoutes(db: DatabaseDriver, options: BackupServiceOptions = {}) {
  const router = Router();
  const backupService = createBackupService(db, options);
  const auditRepo = createAuditRepo(db);

  router.use(requireAuth, requireRole('owner'));

  router.get('/', (req, res) => {
    res.json(backupService.listBackups(req.auth!.user.workshopId));
  });

  router.patch('/config', (req, res) => {
    const body = parseBody(backupConfigSchema, req.body);
    const config = backupService.updateConfig(req.auth!.user.workshopId, body);
    auditRepo.log({
      workshopId: req.auth!.user.workshopId,
      userId: req.auth!.user.id,
      actorName: req.auth!.user.name,
      action: 'backup.config_updated',
      entityType: 'backup_config',
      details: {
        is_enabled: config.is_enabled === 1,
        schedule_hour_pkt: config.schedule_hour_pkt,
        retention_days: config.retention_days,
      },
    });
    res.json({ config });
  });

  router.post('/', async (req, res) => {
    const result = await backupService.createBackup(req.auth!.user.workshopId, 'manual', {
      userId: req.auth!.user.id,
      actorName: req.auth!.user.name,
    });
    res.status(201).json(result);
  });

  router.post('/:filename/validate', (req, res) => {
    const result = backupService.validateFile(String(req.params.filename || ''));
    res.json(result);
  });

  router.get('/:filename/download', (req, res) => {
    const { filename, fullPath } = backupService.getDownloadPath(
      String(req.params.filename || '')
    );
    auditRepo.log({
      workshopId: req.auth!.user.workshopId,
      userId: req.auth!.user.id,
      actorName: req.auth!.user.name,
      action: 'backup.downloaded',
      entityType: 'backup',
      details: { filename },
    });
    res.download(fullPath, filename);
  });

  router.post('/:filename/restore', async (req, res) => {
    const body = parseBody(restoreSchema, req.body);
    const result = await backupService.restoreBackup(
      req.auth!.user.workshopId,
      String(req.params.filename || ''),
      body.confirmation,
      { userId: req.auth!.user.id, actorName: req.auth!.user.name }
    );
    res.json(result);
  });

  return router;
}
