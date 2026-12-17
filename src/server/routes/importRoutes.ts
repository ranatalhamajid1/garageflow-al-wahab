import { Router } from 'express';
import { z } from 'zod';
import type { DatabaseDriver } from '../db/driver.js';
import { createImportService, type ImportEntityType } from '../import/importService.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { parseBody } from '../middleware/validate.js';

const entityEnum = z.enum(['customers', 'vehicles', 'inventory', 'services']);

const previewSchema = z.object({
  entityType: entityEnum,
  csvText: z.string().min(1).max(2_000_000),
  columnMapping: z.record(z.string(), z.string()).optional(),
});

const executeSchema = z.object({
  entityType: entityEnum,
  filename: z.string().trim().min(1).max(120).default('import.csv'),
  csvText: z.string().min(1).max(2_000_000),
  columnMapping: z.record(z.string(), z.string()).optional(),
  confirmed: z.literal(true),
});

function parseEntityParam(raw: unknown): ImportEntityType {
  return entityEnum.parse(String(raw || ''));
}

export function createImportRoutes(db: DatabaseDriver) {
  const router = Router();
  const service = createImportService(db);

  router.use(requireAuth, requireRole('owner'));

  router.get('/history', (req, res) => {
    res.json({ items: service.listHistory(req.auth!.user.workshopId) });
  });

  router.get('/templates/:entity', (req, res) => {
    const entity = parseEntityParam(req.params.entity);
    const { filename, csv } = service.getTemplateCsv(entity);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  });

  router.get('/export/:entity', (req, res) => {
    const entity = parseEntityParam(req.params.entity);
    const { filename, csv } = service.exportEntityCsv(req.auth!.user.workshopId, entity);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  });

  router.post('/preview', (req, res) => {
    const body = parseBody(previewSchema, req.body);
    res.json(service.preview(req.auth!.user.workshopId, body));
  });

  router.post('/execute', (req, res) => {
    const body = parseBody(executeSchema, req.body);
    const result = service.execute(req.auth!.user.workshopId, body, {
      userId: req.auth!.user.id,
      name: req.auth!.user.name,
    });
    res.status(201).json(result);
  });

  return router;
}
