import { Router } from 'express';
import type { DatabaseDriver } from '../db/driver.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { createReportRepo } from '../repositories/reportRepo.js';

export function createReportRoutes(db: DatabaseDriver) {
  const router = Router();
  const repo = createReportRepo(db);

  router.use(requireAuth);

  router.get('/summary', requireRole('owner', 'service_advisor', 'cashier'), (req, res) => {
    const from = typeof req.query.from === 'string' ? req.query.from : undefined;
    const to = typeof req.query.to === 'string' ? req.query.to : undefined;
    res.json(repo.getOperationalReport(req.auth!.user.workshopId, from, to));
  });

  router.get('/export.csv', requireRole('owner', 'service_advisor', 'cashier'), (req, res) => {
    const kind =
      req.query.kind === 'invoices' ||
      req.query.kind === 'inventory' ||
      req.query.kind === 'job_cards'
        ? req.query.kind
        : 'revenue';
    const from = typeof req.query.from === 'string' ? req.query.from : undefined;
    const to = typeof req.query.to === 'string' ? req.query.to : undefined;

    const { filename, csv } = repo.exportCsv(req.auth!.user.workshopId, kind, from, to);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  });

  return router;
}
