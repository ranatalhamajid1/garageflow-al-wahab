import { Router } from 'express';
import { z } from 'zod';
import type { DatabaseDriver } from '../db/driver.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { parseBody, parsePositiveInt } from '../middleware/validate.js';
import { createAppointmentRepo } from '../repositories/appointmentRepo.js';
import { createAuditRepo } from '../repositories/auditRepo.js';
import { createJobCardRepo } from '../repositories/jobCardRepo.js';

const appointmentCreateSchema = z.object({
  customer_id: z.number().int().positive().nullable().optional(),
  vehicle_id: z.number().int().positive().nullable().optional(),
  assigned_mechanic_id: z.number().int().positive().nullable().optional(),
  service_id: z.number().int().positive().nullable().optional(),
  service_type: z.string().trim().min(2).max(120),
  customer_name: z.string().trim().max(120).optional(),
  customer_phone: z.string().trim().max(30).optional(),
  customer_email: z.string().trim().email().nullable().optional().or(z.literal('')),
  vehicle_summary: z.string().trim().max(160).optional(),
  vehicle_type: z.enum(['car', 'motorcycle', 'other']).optional(),
  scheduled_start: z.string().min(10),
  scheduled_end: z.string().min(10).optional(),
  expected_completion_at: z.string().nullable().optional(),
  status: z
    .enum(['requested', 'confirmed', 'arrived', 'converted', 'completed', 'cancelled', 'no_show'])
    .optional(),
  is_walk_in: z.boolean().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

const appointmentUpdateSchema = z.object({
  assigned_mechanic_id: z.number().int().positive().nullable().optional(),
  service_type: z.string().trim().min(2).max(120).optional(),
  scheduled_start: z.string().min(10).optional(),
  scheduled_end: z.string().min(10).optional(),
  expected_completion_at: z.string().nullable().optional(),
  status: z
    .enum(['requested', 'confirmed', 'arrived', 'converted', 'completed', 'cancelled', 'no_show'])
    .optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

const convertSchema = z.object({
  assigned_mechanic_id: z.number().int().positive().nullable().optional(),
  odometer_reading: z.number().int().min(0).nullable().optional(),
  repair_category: z.string().trim().max(80).optional(),
  customer_complaints: z.string().trim().max(1000).optional(),
  registration_number: z.string().trim().max(32).optional(),
  make: z.string().trim().max(60).optional(),
  model: z.string().trim().max(80).optional(),
  vehicle_type: z.enum(['car', 'motorcycle', 'other']).optional(),
});

export function createAppointmentRoutes(db: DatabaseDriver) {
  const router = Router();
  const repo = createAppointmentRepo(db);
  const jobCardRepo = createJobCardRepo(db);
  const auditRepo = createAuditRepo(db);

  router.use(requireAuth);

  router.get('/', (req, res) => {
    const from = typeof req.query.from === 'string' ? req.query.from : undefined;
    const to = typeof req.query.to === 'string' ? req.query.to : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const status =
      typeof req.query.status === 'string' && req.query.status !== 'all'
        ? (req.query.status as Parameters<typeof repo.list>[1] extends infer O
            ? O extends { status?: infer S }
              ? S
              : never
            : never)
        : undefined;
    const mechanicId = req.query.mechanicId ? Number(req.query.mechanicId) : undefined;

    const items = repo.list(req.auth!.user.workshopId, {
      from,
      to,
      search,
      status,
      mechanicId: mechanicId && Number.isFinite(mechanicId) ? mechanicId : undefined,
    });
    res.json({ items });
  });

  router.get('/:id', (req, res) => {
    const id = parsePositiveInt(req.params.id, 'appointment id');
    res.json({ appointment: repo.getById(req.auth!.user.workshopId, id) });
  });

  router.post(
    '/',
    requireRole('owner', 'service_advisor'),
    (req, res) => {
      const body = parseBody(appointmentCreateSchema, req.body);
      const appointment = repo.create(
        req.auth!.user.workshopId,
        {
          ...body,
          customer_email: body.customer_email || null,
        },
        req.auth!.user.id
      );
      auditRepo.log({
        workshopId: req.auth!.user.workshopId,
        userId: req.auth!.user.id,
        actorName: req.auth!.user.name,
        action: 'appointment.created',
        entityType: 'appointment',
        entityId: appointment.id,
        details: { scheduled_start: appointment.scheduled_start },
      });
      res.status(201).json({ appointment });
    }
  );

  router.patch(
    '/:id',
    requireRole('owner', 'service_advisor'),
    (req, res) => {
      const id = parsePositiveInt(req.params.id, 'appointment id');
      const body = parseBody(appointmentUpdateSchema, req.body);
      const appointment = repo.update(req.auth!.user.workshopId, id, body);
      res.json({ appointment });
    }
  );

  router.post(
    '/:id/convert',
    requireRole('owner', 'service_advisor'),
    (req, res) => {
      const id = parsePositiveInt(req.params.id, 'appointment id');
      const body = parseBody(convertSchema, req.body ?? {});
      const jobCard = jobCardRepo.convertAppointmentToJobCard(
        req.auth!.user.workshopId,
        id,
        body,
        { name: req.auth!.user.name, userId: req.auth!.user.id }
      );
      auditRepo.log({
        workshopId: req.auth!.user.workshopId,
        userId: req.auth!.user.id,
        actorName: req.auth!.user.name,
        action: 'appointment.converted',
        entityType: 'job_card',
        entityId: jobCard.job.id,
        details: { appointmentId: id, jobNumber: jobCard.job.job_number },
      });
      res.status(201).json(jobCard);
    }
  );

  router.delete('/:id', requireRole('owner', 'service_advisor'), (req, res) => {
    const id = parsePositiveInt(req.params.id, 'appointment id');
    repo.remove(req.auth!.user.workshopId, id);
    res.json({ ok: true });
  });

  return router;
}
