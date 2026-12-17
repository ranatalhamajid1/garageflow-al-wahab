import { Router } from 'express';
import { z } from 'zod';
import type { DatabaseDriver } from '../db/driver.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { parseBody, parsePositiveInt } from '../middleware/validate.js';
import { createServiceRepo } from '../repositories/serviceRepo.js';

const serviceSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(400).nullable().optional(),
  category: z.string().trim().min(2).max(80),
  vehicle_type: z.enum(['car', 'motorcycle', 'both']).default('both'),
  default_labour_paisa: z.number().int().min(0),
  estimated_minutes: z.number().int().min(15).max(2400).default(60),
});

export function createServiceRoutes(db: DatabaseDriver) {
  const router = Router();
  const repo = createServiceRepo(db);

  router.use(requireAuth);

  router.get('/', (req, res) => {
    const includeInactive = req.query.includeInactive === 'true';
    res.json({ items: repo.list(req.auth!.user.workshopId, !includeInactive) });
  });

  router.post('/', requireRole('owner', 'service_advisor'), (req, res) => {
    const body = parseBody(serviceSchema, req.body);
    const service = repo.create(req.auth!.user.workshopId, body);
    res.status(201).json({ service });
  });

  router.patch('/:id', requireRole('owner', 'service_advisor'), (req, res) => {
    const id = parsePositiveInt(req.params.id, 'service id');
    const body = parseBody(
      serviceSchema.partial().extend({ is_active: z.boolean().optional() }),
      req.body
    );
    const service = repo.update(req.auth!.user.workshopId, id, body);
    res.json({ service });
  });

  router.delete('/:id', requireRole('owner', 'service_advisor'), (req, res) => {
    const id = parsePositiveInt(req.params.id, 'service id');
    repo.remove(req.auth!.user.workshopId, id);
    res.json({ ok: true });
  });

  return router;
}
