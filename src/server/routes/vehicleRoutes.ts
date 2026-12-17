import { Router } from 'express';
import { z } from 'zod';
import type { DatabaseDriver } from '../db/driver.js';
import { AppError } from '../errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { parseBody, parsePositiveInt } from '../middleware/validate.js';
import { createAuditRepo } from '../repositories/auditRepo.js';
import { createVehicleRepo } from '../repositories/vehicleRepo.js';

const vehicleCreateSchema = z.object({
  customer_id: z.number().int().positive(),
  registration_number: z.string().trim().min(2).max(32),
  make: z.string().trim().min(1).max(60),
  model: z.string().trim().min(1).max(80),
  year: z.number().int().min(1950).max(2100).nullable().optional(),
  vehicle_type: z.enum(['car', 'motorcycle', 'other']),
  engine_details: z.string().trim().max(120).nullable().optional(),
  current_mileage: z.number().int().min(0).default(0),
  color: z.string().trim().max(40).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

const vehicleUpdateSchema = vehicleCreateSchema.partial();

export function createVehicleRoutes(db: DatabaseDriver) {
  const router = Router();
  const repo = createVehicleRepo(db);
  const auditRepo = createAuditRepo(db);

  router.use(requireAuth);

  router.get('/', (req, res) => {
    const customerId = req.query.customerId ? Number(req.query.customerId) : undefined;
    const vehicleType =
      req.query.vehicleType === 'car' ||
      req.query.vehicleType === 'motorcycle' ||
      req.query.vehicleType === 'other'
        ? req.query.vehicleType
        : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const page = Number(req.query.page || 1);
    const pageSize = Number(req.query.pageSize || 25);

    res.json(
      repo.list(req.auth!.user.workshopId, {
        customerId: customerId && Number.isFinite(customerId) ? customerId : undefined,
        vehicleType,
        search,
        page: Number.isFinite(page) ? page : 1,
        pageSize: Number.isFinite(pageSize) ? pageSize : 25,
      })
    );
  });

  router.get('/:id', (req, res) => {
    const id = parsePositiveInt(req.params.id, 'vehicle id');
    res.json(repo.getServiceHistory(req.auth!.user.workshopId, id));
  });

  router.post(
    '/',
    requireRole('owner', 'service_advisor'),
    (req, res) => {
      const body = parseBody(vehicleCreateSchema, req.body);
      const vehicle = repo.create(req.auth!.user.workshopId, body);
      auditRepo.log({
        workshopId: req.auth!.user.workshopId,
        userId: req.auth!.user.id,
        actorName: req.auth!.user.name,
        action: 'vehicle.created',
        entityType: 'vehicle',
        entityId: vehicle.id,
        details: { registration: vehicle.registration_number },
      });
      res.status(201).json({ vehicle });
    }
  );

  router.patch(
    '/:id',
    requireRole('owner', 'service_advisor', 'mechanic'),
    (req, res) => {
      const id = parsePositiveInt(req.params.id, 'vehicle id');
      const body = parseBody(vehicleUpdateSchema, req.body);
      if (
        req.auth!.user.role === 'mechanic' &&
        (body.customer_id !== undefined ||
          body.registration_number !== undefined ||
          body.make !== undefined ||
          body.model !== undefined ||
          body.year !== undefined ||
          body.vehicle_type !== undefined ||
          body.color !== undefined)
      ) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'Mechanics may only update vehicle mileage, engine details, and technical notes.'
        );
      }
      const vehicle = repo.update(req.auth!.user.workshopId, id, body);
      res.json({ vehicle });
    }
  );

  router.delete('/:id', requireRole('owner', 'service_advisor'), (req, res) => {
    const id = parsePositiveInt(req.params.id, 'vehicle id');
    repo.remove(req.auth!.user.workshopId, id);
    res.json({ ok: true });
  });

  return router;
}
