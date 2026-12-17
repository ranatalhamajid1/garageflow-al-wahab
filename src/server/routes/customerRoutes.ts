import { Router } from 'express';
import { z } from 'zod';
import { normalizePakistanPhoneForWhatsApp } from '../../shared/time.js';
import type { DatabaseDriver } from '../db/driver.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { parseBody, parsePositiveInt } from '../middleware/validate.js';
import { createAuditRepo } from '../repositories/auditRepo.js';
import { createCustomerRepo } from '../repositories/customerRepo.js';
import { createJobCardRepo } from '../repositories/jobCardRepo.js';
import { createVehicleRepo } from '../repositories/vehicleRepo.js';

const customerCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(7).max(30),
  email: z.string().trim().email().nullable().optional().or(z.literal('')),
  address: z.string().trim().max(300).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  whatsapp_opt_in: z.boolean().optional(),
});

const customerUpdateSchema = customerCreateSchema.partial();

const quickWalkinSchema = z.object({
  customer_name: z.string().trim().min(2).max(120),
  customer_phone: z.string().trim().min(7).max(30),
  customer_address: z.string().trim().max(300).nullable().optional(),
  whatsapp_opt_in: z.boolean().default(true),
  registration_number: z.string().trim().min(2).max(32),
  make: z.string().trim().min(1).max(60),
  model: z.string().trim().min(1).max(80),
  year: z.number().int().min(1950).max(2100).nullable().optional(),
  vehicle_type: z.enum(['car', 'motorcycle', 'other']).default('car'),
  current_mileage: z.number().int().min(0).default(0),
  repair_category: z.string().trim().min(2).max(80).default('General Service'),
  customer_complaints: z.string().trim().min(2).max(2000),
  assigned_mechanic_id: z.number().int().positive().nullable().optional(),
});

export function createCustomerRoutes(db: DatabaseDriver) {
  const router = Router();
  const repo = createCustomerRepo(db);
  const auditRepo = createAuditRepo(db);

  router.use(requireAuth);

  router.get('/', (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const archived =
      req.query.archived === 'archived' || req.query.archived === 'all'
        ? req.query.archived
        : 'active';
    const hasOutstanding = req.query.hasOutstanding === 'true';
    const page = Number(req.query.page || 1);
    const pageSize = Number(req.query.pageSize || 20);

    const result = repo.list(req.auth!.user.workshopId, {
      search,
      archived,
      hasOutstanding,
      page: Number.isFinite(page) ? page : 1,
      pageSize: Number.isFinite(pageSize) ? pageSize : 20,
    });
    res.json(result);
  });

  router.get('/:id', (req, res) => {
    const id = parsePositiveInt(req.params.id, 'customer id');
    res.json(repo.getDetail(req.auth!.user.workshopId, id));
  });

  router.post(
    '/quick-walkin',
    requireRole('owner', 'service_advisor'),
    (req, res) => {
      const body = parseBody(quickWalkinSchema, req.body);
      const workshopId = req.auth!.user.workshopId;
      const vehicleRepo = createVehicleRepo(db);
      const jobCardRepo = createJobCardRepo(db);

      const out = db.transaction(() => {
        const targetNorm =
          normalizePakistanPhoneForWhatsApp(body.customer_phone) ||
          body.customer_phone.replace(/\D+/g, '');
        const existingCustomers = db.all<{ id: number; phone: string }>(
          'SELECT id, phone FROM customers WHERE workshop_id = ?',
          [workshopId]
        );
        const matchedCust = existingCustomers.find((c) => {
          const cNorm = normalizePakistanPhoneForWhatsApp(c.phone) || c.phone.replace(/\D+/g, '');
          return cNorm && cNorm === targetNorm;
        });

        const customer = matchedCust
          ? repo.getById(workshopId, matchedCust.id)
          : repo.create(workshopId, {
              name: body.customer_name,
              phone: body.customer_phone,
              address: body.customer_address ?? null,
              whatsapp_opt_in: body.whatsapp_opt_in,
            });

        const plate = body.registration_number.trim().toUpperCase();
        const existingVeh = db.get<{ id: number; customer_id: number }>(
          'SELECT id, customer_id FROM vehicles WHERE workshop_id = ? AND upper(registration_number) = ?',
          [workshopId, plate]
        );
        const vehicle = existingVeh
          ? vehicleRepo.getById(workshopId, existingVeh.id)
          : vehicleRepo.create(workshopId, {
              customer_id: customer.id,
              registration_number: plate,
              make: body.make,
              model: body.model,
              year: body.year ?? null,
              vehicle_type: body.vehicle_type,
              current_mileage: body.current_mileage,
            });

        const jobCard = jobCardRepo.create(
          workshopId,
          {
            customer_id: vehicle.customer_id,
            vehicle_id: vehicle.id,
            assigned_mechanic_id: body.assigned_mechanic_id ?? null,
            repair_category: body.repair_category,
            customer_complaints: body.customer_complaints,
            odometer_reading: body.current_mileage,
            status: 'booked',
          },
          { name: req.auth!.user.name, userId: req.auth!.user.id }
        );

        return { customer, vehicle, jobCard };
      });

      auditRepo.log({
        workshopId,
        userId: req.auth!.user.id,
        actorName: req.auth!.user.name,
        action: 'walkin.created',
        entityType: 'job_card',
        entityId: out.jobCard.job.id,
        details: { jobNumber: out.jobCard.job.job_number, plate: out.vehicle.registration_number },
      });

      res.status(201).json(out);
    }
  );

  router.post(
    '/',
    requireRole('owner', 'service_advisor', 'cashier'),
    (req, res) => {
      const body = parseBody(customerCreateSchema, req.body);
      const customer = repo.create(req.auth!.user.workshopId, {
        ...body,
        email: body.email || null,
      });
      auditRepo.log({
        workshopId: req.auth!.user.workshopId,
        userId: req.auth!.user.id,
        actorName: req.auth!.user.name,
        action: 'customer.created',
        entityType: 'customer',
        entityId: customer.id,
        details: { name: customer.name, phone: customer.phone },
      });
      res.status(201).json({ customer });
    }
  );

  router.patch(
    '/:id',
    requireRole('owner', 'service_advisor', 'cashier'),
    (req, res) => {
      const id = parsePositiveInt(req.params.id, 'customer id');
      const body = parseBody(customerUpdateSchema, req.body);
      const customer = repo.update(req.auth!.user.workshopId, id, {
        ...body,
        email: body.email === '' ? null : body.email,
      });
      auditRepo.log({
        workshopId: req.auth!.user.workshopId,
        userId: req.auth!.user.id,
        actorName: req.auth!.user.name,
        action: 'customer.updated',
        entityType: 'customer',
        entityId: customer.id,
      });
      res.json({ customer });
    }
  );

  router.post(
    '/quick-walkin',
    requireRole('owner', 'service_advisor'),
    (req, res) => {
      const body = parseBody(quickWalkinSchema, req.body);
      const workshopId = req.auth!.user.workshopId;
      const vehicleRepo = createVehicleRepo(db);
      const jobCardRepo = createJobCardRepo(db);

      const out = db.transaction(() => {
        const targetNorm =
          normalizePakistanPhoneForWhatsApp(body.customer_phone) ||
          body.customer_phone.replace(/\D+/g, '');
        const existingCustomers = db.all<{ id: number; phone: string }>(
          'SELECT id, phone FROM customers WHERE workshop_id = ?',
          [workshopId]
        );
        const matchedCust = existingCustomers.find((c) => {
          const cNorm = normalizePakistanPhoneForWhatsApp(c.phone) || c.phone.replace(/\D+/g, '');
          return cNorm && cNorm === targetNorm;
        });

        const customer = matchedCust
          ? repo.getById(workshopId, matchedCust.id)
          : repo.create(workshopId, {
              name: body.customer_name,
              phone: body.customer_phone,
              address: body.customer_address ?? null,
              whatsapp_opt_in: body.whatsapp_opt_in,
            });

        const plate = body.registration_number.trim().toUpperCase();
        const existingVeh = db.get<{ id: number; customer_id: number }>(
          'SELECT id, customer_id FROM vehicles WHERE workshop_id = ? AND upper(registration_number) = ?',
          [workshopId, plate]
        );
        const vehicle = existingVeh
          ? vehicleRepo.getById(workshopId, existingVeh.id)
          : vehicleRepo.create(workshopId, {
              customer_id: customer.id,
              registration_number: plate,
              make: body.make,
              model: body.model,
              year: body.year ?? null,
              vehicle_type: body.vehicle_type,
              current_mileage: body.current_mileage,
            });

        const jobCard = jobCardRepo.create(
          workshopId,
          {
            customer_id: vehicle.customer_id,
            vehicle_id: vehicle.id,
            assigned_mechanic_id: body.assigned_mechanic_id ?? null,
            repair_category: body.repair_category,
            customer_complaints: body.customer_complaints,
            odometer_reading: body.current_mileage,
            status: 'booked',
          },
          { name: req.auth!.user.name, userId: req.auth!.user.id }
        );

        return { customer, vehicle, jobCard };
      });

      auditRepo.log({
        workshopId,
        userId: req.auth!.user.id,
        actorName: req.auth!.user.name,
        action: 'walkin.created',
        entityType: 'job_card',
        entityId: out.jobCard.job.id,
        details: { jobNumber: out.jobCard.job.job_number, plate: out.vehicle.registration_number },
      });

      res.status(201).json(out);
    }
  );

  router.post(
    '/:id/archive',
    requireRole('owner', 'service_advisor'),
    (req, res) => {
      const id = parsePositiveInt(req.params.id, 'customer id');
      const isArchived = req.body?.is_archived !== false;
      const customer = repo.archive(req.auth!.user.workshopId, id, isArchived);
      auditRepo.log({
        workshopId: req.auth!.user.workshopId,
        userId: req.auth!.user.id,
        actorName: req.auth!.user.name,
        action: isArchived ? 'customer.archived' : 'customer.restored',
        entityType: 'customer',
        entityId: customer.id,
      });
      res.json({ customer });
    }
  );

  router.delete('/:id', requireRole('owner', 'service_advisor'), (req, res) => {
    const id = parsePositiveInt(req.params.id, 'customer id');
    repo.remove(req.auth!.user.workshopId, id);
    auditRepo.log({
      workshopId: req.auth!.user.workshopId,
      userId: req.auth!.user.id,
      actorName: req.auth!.user.name,
      action: 'customer.deleted',
      entityType: 'customer',
      entityId: id,
    });
    res.json({ ok: true });
  });

  return router;
}
