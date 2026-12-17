import { Router } from 'express';
import { z } from 'zod';
import { createAutomationEngine } from '../automation/engine.js';
import type { DatabaseDriver } from '../db/driver.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { parseBody, parsePositiveInt } from '../middleware/validate.js';
import { createAuditRepo } from '../repositories/auditRepo.js';
import { createInventoryRepo } from '../repositories/inventoryRepo.js';

const partCreateSchema = z.object({
  sku: z.string().trim().min(2).max(40),
  name: z.string().trim().min(2).max(140),
  category: z.string().trim().max(60).default('General'),
  vehicle_compatibility: z.string().trim().max(120).default('Universal'),
  unit: z.string().trim().max(24).default('pcs'),
  purchase_cost_paisa: z.number().int().min(0),
  selling_price_paisa: z.number().int().min(0),
  quantity_on_hand: z.number().int().min(0).default(0),
  reorder_level: z.number().int().min(0).default(5),
  supplier_name: z.string().trim().max(120).nullable().optional(),
  supplier_phone: z.string().trim().max(30).nullable().optional(),
});

const purchaseSchema = z.object({
  quantity: z.number().int().positive(),
  unit_cost_paisa: z.number().int().min(0).optional(),
  supplier_name: z.string().trim().max(120).nullable().optional(),
  note: z.string().trim().max(400).nullable().optional(),
});

const adjustSchema = z.object({
  quantity_delta: z.number().int().refine((n) => n !== 0, 'Delta cannot be zero'),
  note: z.string().trim().min(2).max(400),
});

export function createInventoryRoutes(db: DatabaseDriver) {
  const router = Router();
  const repo = createInventoryRepo(db);
  const auditRepo = createAuditRepo(db);
  const automationEngine = createAutomationEngine(db);

  router.use(requireAuth);

  router.get('/', (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const lowStockOnly = req.query.lowStockOnly === 'true';
    const includeInactive = req.query.includeInactive === 'true';

    res.json({
      items: repo.list(req.auth!.user.workshopId, {
        search,
        category,
        lowStockOnly,
        includeInactive,
      }),
    });
  });

  router.get('/movements/all', (req, res) => {
    const itemId = req.query.itemId ? Number(req.query.itemId) : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : 100;
    res.json({
      items: repo.listMovements(
        req.auth!.user.workshopId,
        itemId && Number.isFinite(itemId) ? itemId : undefined,
        Number.isFinite(limit) ? limit : 100
      ),
    });
  });

  router.get('/:id', (req, res) => {
    const id = parsePositiveInt(req.params.id, 'part id');
    const item = repo.getById(req.auth!.user.workshopId, id);
    const movements = repo.listMovements(req.auth!.user.workshopId, id, 50);
    res.json({ item, movements });
  });

  router.post('/', requireRole('owner', 'service_advisor'), (req, res) => {
    const body = parseBody(partCreateSchema, req.body);
    const item = repo.create(req.auth!.user.workshopId, body, req.auth!.user.id);
    auditRepo.log({
      workshopId: req.auth!.user.workshopId,
      userId: req.auth!.user.id,
      actorName: req.auth!.user.name,
      action: 'inventory.created',
      entityType: 'inventory_item',
      entityId: item.id,
      details: { sku: item.sku, qty: item.quantity_on_hand },
    });
    res.status(201).json({ item });
  });

  router.patch('/:id', requireRole('owner', 'service_advisor'), (req, res) => {
    const id = parsePositiveInt(req.params.id, 'part id');
    const body = parseBody(
      partCreateSchema
        .omit({ quantity_on_hand: true })
        .partial()
        .extend({ is_active: z.boolean().optional() }),
      req.body
    );
    const item = repo.update(req.auth!.user.workshopId, id, body);
    res.json({ item });
  });

  router.post('/:id/purchase', requireRole('owner', 'service_advisor'), (req, res) => {
    const id = parsePositiveInt(req.params.id, 'part id');
    const body = parseBody(purchaseSchema, req.body);
    const item = repo.recordPurchase(req.auth!.user.workshopId, id, body, req.auth!.user.id);
    auditRepo.log({
      workshopId: req.auth!.user.workshopId,
      userId: req.auth!.user.id,
      actorName: req.auth!.user.name,
      action: 'inventory.purchase',
      entityType: 'inventory_item',
      entityId: item.id,
      details: { quantity: body.quantity, balance: item.quantity_on_hand },
    });
    res.json({ item });
  });

  router.post('/:id/adjust', requireRole('owner', 'service_advisor'), async (req, res) => {
    const id = parsePositiveInt(req.params.id, 'part id');
    const body = parseBody(adjustSchema, req.body);
    const item = repo.adjustStock(req.auth!.user.workshopId, id, body, req.auth!.user.id);
    await automationEngine.runRule(req.auth!.user.workshopId, 'low_stock_detection', 'scheduler');
    auditRepo.log({
      workshopId: req.auth!.user.workshopId,
      userId: req.auth!.user.id,
      actorName: req.auth!.user.name,
      action: 'inventory.adjusted',
      entityType: 'inventory_item',
      entityId: item.id,
      details: { delta: body.quantity_delta, balance: item.quantity_on_hand },
    });
    res.json({ item });
  });

  router.delete('/:id', requireRole('owner'), (req, res) => {
    const id = parsePositiveInt(req.params.id, 'part id');
    repo.remove(req.auth!.user.workshopId, id);
    res.json({ ok: true });
  });

  return router;
}
