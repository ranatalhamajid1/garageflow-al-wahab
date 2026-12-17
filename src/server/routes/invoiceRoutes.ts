import { Router } from 'express';
import { z } from 'zod';
import type { DatabaseDriver } from '../db/driver.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { parseBody, parsePositiveInt } from '../middleware/validate.js';
import { createAuditRepo } from '../repositories/auditRepo.js';
import { createInvoiceRepo } from '../repositories/invoiceRepo.js';

const createInvoiceSchema = z.object({
  discount_paisa: z.number().int().min(0).optional(),
  tax_rate_bps: z.number().int().min(0).max(10000).optional(),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

const recordPaymentSchema = z.object({
  amount_paisa: z.number().int().positive(),
  payment_method_code: z.string().trim().min(1).max(40),
  reference_no: z.string().trim().max(100).nullable().optional(),
  notes: z.string().trim().max(400).nullable().optional(),
  paid_at: z.string().optional(),
});

export function createInvoiceRoutes(db: DatabaseDriver) {
  const router = Router();
  const repo = createInvoiceRepo(db);
  const auditRepo = createAuditRepo(db);

  router.use(requireAuth);

  router.get('/', requireRole('owner', 'service_advisor', 'cashier'), (req, res) => {
    const status =
      typeof req.query.status === 'string' && req.query.status !== 'all'
        ? (req.query.status as Parameters<typeof repo.list>[1] extends infer O
            ? O extends { status?: infer S }
              ? S
              : never
            : never)
        : undefined;
    const customerId = req.query.customerId ? Number(req.query.customerId) : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const page = Number(req.query.page || 1);
    const pageSize = Number(req.query.pageSize || 25);

    res.json(
      repo.list(req.auth!.user.workshopId, {
        status,
        customerId: customerId && Number.isFinite(customerId) ? customerId : undefined,
        search,
        page: Number.isFinite(page) ? page : 1,
        pageSize: Number.isFinite(pageSize) ? pageSize : 25,
      })
    );
  });

  router.get('/:id', requireRole('owner', 'service_advisor', 'cashier'), (req, res) => {
    const id = parsePositiveInt(req.params.id, 'invoice id');
    res.json(repo.getById(req.auth!.user.workshopId, id));
  });

  router.post(
    '/from-job/:jobCardId',
    requireRole('owner', 'service_advisor', 'cashier'),
    (req, res) => {
      const jobCardId = parsePositiveInt(req.params.jobCardId, 'job card id');
      const body = parseBody(createInvoiceSchema, req.body ?? {});
      const detail = repo.createFromJobCard(req.auth!.user.workshopId, jobCardId, body, {
        name: req.auth!.user.name,
        userId: req.auth!.user.id,
      });
      auditRepo.log({
        workshopId: req.auth!.user.workshopId,
        userId: req.auth!.user.id,
        actorName: req.auth!.user.name,
        action: 'invoice.created',
        entityType: 'invoice',
        entityId: detail.invoice.id,
        details: { invoiceNumber: detail.invoice.invoice_number },
      });
      res.status(201).json(detail);
    }
  );

  router.get('/:id/payments', requireRole('owner', 'service_advisor', 'cashier'), (req, res) => {
    const id = parsePositiveInt(req.params.id, 'invoice id');
    const detail = repo.getById(req.auth!.user.workshopId, id);
    res.json({ items: detail.payments });
  });

  router.post(
    '/:id/payments',
    requireRole('owner', 'cashier', 'service_advisor'),
    (req, res) => {
      const id = parsePositiveInt(req.params.id, 'invoice id');
      const body = parseBody(recordPaymentSchema, req.body);
      const result = repo.recordPayment(req.auth!.user.workshopId, id, body, {
        name: req.auth!.user.name,
        userId: req.auth!.user.id,
      });
      auditRepo.log({
        workshopId: req.auth!.user.workshopId,
        userId: req.auth!.user.id,
        actorName: req.auth!.user.name,
        action: 'payment.recorded',
        entityType: 'payment',
        entityId: result.payment.id,
        details: {
          receiptNumber: result.payment.receipt_number,
          amountPaisa: result.payment.amount_paisa,
        },
      });
      res.status(201).json(result);
    }
  );

  return router;
}
