import { Router } from 'express';
import { z } from 'zod';
import type { BackupServiceOptions } from '../backup/backupService.js';
import type { DatabaseDriver } from '../db/driver.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { parseBody, parsePositiveInt } from '../middleware/validate.js';
import { createPilotRepo, type FeedbackStatus } from '../repositories/pilotRepo.js';

const feedbackCreateSchema = z.object({
  category: z.enum(['usability', 'workflow', 'bug', 'data', 'automation', 'suggestion']),
  module_area: z.string().trim().min(2).max(80),
  severity: z.enum(['low', 'medium', 'high']),
  message: z.string().trim().min(5).max(1500),
});

const feedbackUpdateSchema = z.object({
  status: z.enum(['open', 'in_review', 'resolved', 'deferred']),
  owner_notes: z.string().trim().max(1000).nullable().optional(),
});

const pilotControlsSchema = z.object({
  pilot_mode_enabled: z.boolean().optional(),
  staff_accounts_approved: z.boolean().optional(),
  permissions_verified: z.boolean().optional(),
});

const activateProductionSchema = z.object({
  confirmation: z.literal('ACTIVATE_PRODUCTION'),
  ownerName: z.string().trim().min(2).max(120),
});

const reconciliationCreateSchema = z.object({
  check_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  area: z.enum([
    'appointments',
    'job_cards',
    'repair_status',
    'inventory',
    'payments',
    'outstanding_balances',
    'staff_usability',
    'automation_reliability',
  ]),
  records_checked: z.number().int().min(0).max(100000),
  mismatches_found: z.number().int().min(0).max(100000),
  status: z.enum(['matched', 'discrepancy_logged', 'resolved']),
  notes: z.string().trim().max(1000).nullable().optional(),
});

export function createPilotRoutes(db: DatabaseDriver, backupOptions: BackupServiceOptions = {}) {
  const router = Router();
  const repo = createPilotRepo(db, backupOptions);

  router.use(requireAuth);

  // Any authenticated workshop team member can submit feedback & see their own submissions
  router.post('/feedback', (req, res) => {
    const body = parseBody(feedbackCreateSchema, req.body);
    const feedback = repo.createFeedback(
      req.auth!.user.workshopId,
      {
        id: req.auth!.user.id,
        name: req.auth!.user.name,
        role: req.auth!.user.role,
      },
      body
    );
    res.status(201).json({ feedback });
  });

  router.get('/feedback/mine', (req, res) => {
    const items = repo.listMyFeedback(req.auth!.user.workshopId, req.auth!.user.id);
    res.json({ items });
  });

  // Owner-only pilot monitoring, production activation gate, feedback triage, reconciliation & diagnostics
  router.get('/overview', requireRole('owner'), (req, res) => {
    res.json(repo.getPilotOverview(req.auth!.user.workshopId));
  });

  router.patch('/controls', requireRole('owner'), (req, res) => {
    const body = parseBody(pilotControlsSchema, req.body);
    const workshop = repo.updatePilotControls(
      req.auth!.user.workshopId,
      { id: req.auth!.user.id, name: req.auth!.user.name },
      body
    );
    res.json({ workshop });
  });

  router.post('/activate', requireRole('owner'), (req, res) => {
    const body = parseBody(activateProductionSchema, req.body);
    const result = repo.recordProductionActivation(
      req.auth!.user.workshopId,
      { id: req.auth!.user.id, name: req.auth!.user.name },
      body.ownerName
    );
    res.json(result);
  });

  router.get('/feedback', requireRole('owner'), (req, res) => {
    const raw = typeof req.query.status === 'string' ? req.query.status : '';
    const status: FeedbackStatus | undefined =
      raw === 'open' || raw === 'in_review' || raw === 'resolved' || raw === 'deferred'
        ? raw
        : undefined;
    res.json({ items: repo.listAllFeedback(req.auth!.user.workshopId, status) });
  });

  router.patch('/feedback/:id', requireRole('owner'), (req, res) => {
    const id = parsePositiveInt(req.params.id, 'feedback id');
    const body = parseBody(feedbackUpdateSchema, req.body);
    const feedback = repo.updateFeedbackStatus(
      req.auth!.user.workshopId,
      id,
      { id: req.auth!.user.id, name: req.auth!.user.name },
      body
    );
    res.json({ feedback });
  });

  router.post('/reconciliations', requireRole('owner'), (req, res) => {
    const body = parseBody(reconciliationCreateSchema, req.body);
    const log = repo.createReconciliation(
      req.auth!.user.workshopId,
      { id: req.auth!.user.id, name: req.auth!.user.name },
      body
    );
    res.status(201).json({ reconciliation: log });
  });

  router.get('/diagnostics', requireRole('owner'), (req, res) => {
    const payload = repo.buildSanitizedDiagnostics(req.auth!.user.workshopId);
    if (req.query.download === '1' || req.query.download === 'true') {
      const stamp = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="garageflow-sanitized-diagnostics-${stamp}.json"`
      );
    }
    res.json(payload);
  });

  return router;
}
