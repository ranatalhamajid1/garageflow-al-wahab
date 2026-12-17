import { Router } from 'express';
import { z } from 'zod';
import { createAutomationEngine } from '../automation/engine.js';
import type { DatabaseDriver } from '../db/driver.js';
import { AppError } from '../errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { parseBody, parsePositiveInt } from '../middleware/validate.js';
import { createAuditRepo } from '../repositories/auditRepo.js';
import { createEstimateRepo } from '../repositories/estimateRepo.js';
import { createJobCardRepo } from '../repositories/jobCardRepo.js';

const jobCreateSchema = z.object({
  customer_id: z.number().int().positive(),
  vehicle_id: z.number().int().positive(),
  assigned_mechanic_id: z.number().int().positive().nullable().optional(),
  repair_category: z.string().trim().min(2).max(80).default('General Service'),
  customer_complaints: z.string().trim().min(2).max(2000),
  inspection_findings: z.string().trim().max(2000).nullable().optional(),
  repair_notes: z.string().trim().max(2000).nullable().optional(),
  odometer_reading: z.number().int().min(0).nullable().optional(),
  estimated_completion_at: z.string().nullable().optional(),
});

const jobUpdateSchema = z.object({
  assigned_mechanic_id: z.number().int().positive().nullable().optional(),
  repair_category: z.string().trim().min(2).max(80).optional(),
  customer_complaints: z.string().trim().min(2).max(2000).optional(),
  inspection_findings: z.string().trim().max(2000).nullable().optional(),
  repair_notes: z.string().trim().max(2000).nullable().optional(),
  odometer_reading: z.number().int().min(0).nullable().optional(),
  estimated_completion_at: z.string().nullable().optional(),
});

const statusSchema = z.object({
  status: z.enum([
    'booked',
    'inspection',
    'awaiting_approval',
    'in_progress',
    'parts_pending',
    'ready_for_collection',
    'delivered',
    'cancelled',
  ]),
  note: z.string().trim().max(500).optional(),
});

const labourSchema = z.object({
  service_id: z.number().int().positive().nullable().optional(),
  description: z.string().trim().min(2).max(200),
  hours: z.number().min(0).max(200).default(1),
  amount_paisa: z.number().int().min(0),
});

const partSchema = z.object({
  inventory_item_id: z.number().int().positive(),
  quantity: z.number().int().positive(),
  unit_price_paisa: z.number().int().min(0).optional(),
});

const estimateSchema = z.object({
  discount_paisa: z.number().int().min(0).default(0),
  tax_rate_bps: z.number().int().min(0).max(10000).optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  send_immediately: z.boolean().default(true),
});

export function createJobCardRoutes(db: DatabaseDriver) {
  const router = Router();
  const repo = createJobCardRepo(db);
  const estimateRepo = createEstimateRepo(db);
  const auditRepo = createAuditRepo(db);
  const automationEngine = createAutomationEngine(db);

  router.use(requireAuth);

  router.get('/', (req, res) => {
    const status =
      typeof req.query.status === 'string' && req.query.status !== 'all'
        ? (req.query.status as Parameters<typeof repo.list>[1] extends infer O
            ? O extends { status?: infer S }
              ? S
              : never
            : never)
        : undefined;
    const mechanicId = req.query.mechanicId ? Number(req.query.mechanicId) : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const page = Number(req.query.page || 1);
    const pageSize = Number(req.query.pageSize || 25);

    res.json(
      repo.list(req.auth!.user.workshopId, {
        status,
        mechanicId: mechanicId && Number.isFinite(mechanicId) ? mechanicId : undefined,
        search,
        page: Number.isFinite(page) ? page : 1,
        pageSize: Number.isFinite(pageSize) ? pageSize : 25,
      })
    );
  });

  router.get('/:id', (req, res) => {
    const id = parsePositiveInt(req.params.id, 'job card id');
    res.json(repo.getById(req.auth!.user.workshopId, id));
  });

  router.post('/', requireRole('owner', 'service_advisor'), (req, res) => {
    const body = parseBody(jobCreateSchema, req.body);
    const created = repo.create(req.auth!.user.workshopId, body, {
      name: req.auth!.user.name,
      userId: req.auth!.user.id,
    });
    auditRepo.log({
      workshopId: req.auth!.user.workshopId,
      userId: req.auth!.user.id,
      actorName: req.auth!.user.name,
      action: 'job_card.created',
      entityType: 'job_card',
      entityId: created.job.id,
      details: { jobNumber: created.job.job_number },
    });
    res.status(201).json(created);
  });

  router.patch('/:id', requireRole('owner', 'service_advisor', 'mechanic'), (req, res) => {
    const id = parsePositiveInt(req.params.id, 'job card id');
    const body = parseBody(jobUpdateSchema, req.body);
    if (
      req.auth!.user.role === 'mechanic' &&
      (body.assigned_mechanic_id !== undefined ||
        body.repair_category !== undefined ||
        body.customer_complaints !== undefined)
    ) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Mechanics may update inspection findings, repair notes, odometer, and completion estimate only.'
      );
    }
    const updated = repo.update(req.auth!.user.workshopId, id, body, {
      name: req.auth!.user.name,
      userId: req.auth!.user.id,
    });
    res.json(updated);
  });

  router.post('/:id/status', requireRole('owner', 'service_advisor', 'mechanic'), (req, res) => {
    const id = parsePositiveInt(req.params.id, 'job card id');
    const body = parseBody(statusSchema, req.body);
    const updated = repo.updateStatus(req.auth!.user.workshopId, id, body.status, body.note, {
      type: 'user',
      name: req.auth!.user.name,
      userId: req.auth!.user.id,
    });
    auditRepo.log({
      workshopId: req.auth!.user.workshopId,
      userId: req.auth!.user.id,
      actorName: req.auth!.user.name,
      action: 'job_card.status_changed',
      entityType: 'job_card',
      entityId: id,
      details: { status: body.status },
    });
    res.json(updated);
  });

  router.post('/:id/labour', requireRole('owner', 'service_advisor', 'mechanic'), (req, res) => {
    const id = parsePositiveInt(req.params.id, 'job card id');
    const body = parseBody(labourSchema, req.body);
    const updated = repo.addLabour(req.auth!.user.workshopId, id, body, {
      name: req.auth!.user.name,
      userId: req.auth!.user.id,
    });
    res.status(201).json(updated);
  });

  router.delete(
    '/:id/labour/:labourId',
    requireRole('owner', 'service_advisor'),
    (req, res) => {
      const id = parsePositiveInt(req.params.id, 'job card id');
      const labourId = parsePositiveInt(req.params.labourId, 'labour id');
      const updated = repo.removeLabour(req.auth!.user.workshopId, id, labourId, {
        name: req.auth!.user.name,
        userId: req.auth!.user.id,
      });
      res.json(updated);
    }
  );

  router.post(
    '/:id/parts',
    requireRole('owner', 'service_advisor', 'mechanic'),
    async (req, res) => {
      const id = parsePositiveInt(req.params.id, 'job card id');
      const body = parseBody(partSchema, req.body);
      const updated = repo.addPart(req.auth!.user.workshopId, id, body, {
        name: req.auth!.user.name,
        userId: req.auth!.user.id,
      });
      // Immediately evaluate low stock threshold if enabled
      await automationEngine.runRule(req.auth!.user.workshopId, 'low_stock_detection', 'scheduler');
      res.status(201).json(updated);
    }
  );

  router.delete(
    '/:id/parts/:partId',
    requireRole('owner', 'service_advisor'),
    (req, res) => {
      const id = parsePositiveInt(req.params.id, 'job card id');
      const partId = parsePositiveInt(req.params.partId, 'job part id');
      const updated = repo.removePart(req.auth!.user.workshopId, id, partId, {
        name: req.auth!.user.name,
        userId: req.auth!.user.id,
      });
      res.json(updated);
    }
  );

  router.post('/:id/estimates', requireRole('owner', 'service_advisor'), (req, res) => {
    const id = parsePositiveInt(req.params.id, 'job card id');
    const body = parseBody(estimateSchema, req.body ?? {});
    const created = estimateRepo.createFromJobCard(req.auth!.user.workshopId, id, body, {
      name: req.auth!.user.name,
      userId: req.auth!.user.id,
    });
    auditRepo.log({
      workshopId: req.auth!.user.workshopId,
      userId: req.auth!.user.id,
      actorName: req.auth!.user.name,
      action: 'estimate.created',
      entityType: 'estimate',
      entityId: created.estimate.id,
      details: { estimateNumber: created.estimate.estimate_number },
    });
    res.status(201).json(created);
  });

  return router;
}

export function createEstimateRoutes(db: DatabaseDriver) {
  const router = Router();
  const repo = createEstimateRepo(db);
  router.use(requireAuth);

  router.get('/', (req, res) => {
    const jobCardId = req.query.jobCardId ? Number(req.query.jobCardId) : undefined;
    res.json({
      items: repo.list(
        req.auth!.user.workshopId,
        jobCardId && Number.isFinite(jobCardId) ? jobCardId : undefined
      ),
    });
  });

  router.get('/:id', (req, res) => {
    const id = parsePositiveInt(req.params.id, 'estimate id');
    res.json(repo.getById(req.auth!.user.workshopId, id));
  });

  router.post('/:id/send', requireRole('owner', 'service_advisor'), (req, res) => {
    const id = parsePositiveInt(req.params.id, 'estimate id');
    res.json(
      repo.markSent(req.auth!.user.workshopId, id, {
        name: req.auth!.user.name,
        userId: req.auth!.user.id,
      })
    );
  });

  return router;
}
