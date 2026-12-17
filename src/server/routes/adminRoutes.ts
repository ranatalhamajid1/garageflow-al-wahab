import { Router } from 'express';
import { z } from 'zod';
import { isSmtpConfigured } from '../automation/email.js';
import { isDemoModeAllowed } from '../config.js';
import type { DatabaseDriver } from '../db/driver.js';
import { resetDemoData } from '../db/seed.js';
import { AppError } from '../errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { strongPasswordSchema, validateLogoDataUrl } from '../middleware/security.js';
import { parseBody, parsePositiveInt } from '../middleware/validate.js';
import { createAuditRepo } from '../repositories/auditRepo.js';
import { createReportRepo } from '../repositories/reportRepo.js';
import { createWorkshopRepo } from '../repositories/workshopRepo.js';

const teamCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email(),
  phone: z.string().trim().max(30).nullable().optional(),
  role: z.enum(['owner', 'service_advisor', 'mechanic', 'cashier']),
  password: strongPasswordSchema,
});

const teamUpdateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  role: z.enum(['owner', 'service_advisor', 'mechanic', 'cashier']).optional(),
  is_active: z.boolean().optional(),
});

const resetPasswordSchema = z.object({
  password: strongPasswordSchema,
});

const operatingHoursDaySchema = z.object({
  open: z.string().regex(/^\d{2}:\d{2}$/),
  close: z.string().regex(/^\d{2}:\d{2}$/),
});

const weekdayEnum = z.enum([
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
]);

const workshopUpdateSchema = z.object({
  name: z.string().trim().min(2).max(140).optional(),
  city: z.string().trim().min(2).max(80).optional(),
  address: z.string().trim().min(4).max(260).optional(),
  phone: z.string().trim().min(7).max(30).optional(),
  email: z.string().trim().email().nullable().optional().or(z.literal('')),
  logo_data_url: z.string().nullable().optional(),
  currency: z.string().trim().min(3).max(8).optional(),
  timezone: z.string().trim().min(3).max(60).optional(),
  operating_hours: z.record(weekdayEnum, operatingHoursDaySchema).optional(),
  weekly_holidays: z.array(weekdayEnum).max(7).optional(),
  appointment_slot_minutes: z.number().int().min(15).max(480).optional(),
  max_concurrent_bookings: z.number().int().min(1).max(50).optional(),
  tax_label: z.string().trim().min(1).max(40).optional(),
  tax_rate_bps: z.number().int().min(0).max(10000).optional(),
  job_prefix: z.string().trim().min(1).max(10).optional(),
  invoice_prefix: z.string().trim().min(1).max(10).optional(),
  estimate_prefix: z.string().trim().min(1).max(10).optional(),
  job_next_number: z.number().int().min(1).max(999999).optional(),
  invoice_next_number: z.number().int().min(1).max(999999).optional(),
  estimate_next_number: z.number().int().min(1).max(999999).optional(),
  invoice_due_days: z.number().int().min(0).max(365).optional(),
  brand_tagline: z.string().trim().min(2).max(120).optional(),
  ui_language: z.enum(['en', 'ur']).optional(),
  message_language: z.enum(['en', 'ur']).optional(),
  profile_verified_by_owner: z.boolean().optional(),
  supports_motorcycles: z.boolean().optional(),
  google_maps_url: z
    .string()
    .trim()
    .max(500)
    .refine(
      (v) => v === '' || /^https?:\/\/.+/i.test(v),
      'Google Maps link must start with http:// or https://'
    )
    .nullable()
    .optional(),
  whatsapp_phone: z.string().trim().max(30).nullable().optional(),
});

const paymentMethodSchema = z.object({
  code: z.string().trim().min(2).max(30),
  name: z.string().trim().min(2).max(80),
  instructions: z.string().trim().max(300).nullable().optional(),
});

export function createDashboardRoutes(db: DatabaseDriver) {
  const router = Router();
  const reportRepo = createReportRepo(db);
  router.use(requireAuth);

  router.get('/overview', (req, res) => {
    res.json(reportRepo.getDashboardOverview(req.auth!.user.workshopId));
  });

  return router;
}

export function createTeamRoutes(db: DatabaseDriver) {
  const router = Router();
  const workshopRepo = createWorkshopRepo(db);
  const auditRepo = createAuditRepo(db);

  router.use(requireAuth);

  // All authenticated staff can view mechanics/team list for job & appointment assignment
  router.get('/', (req, res) => {
    const role =
      req.query.role === 'owner' ||
      req.query.role === 'service_advisor' ||
      req.query.role === 'mechanic' ||
      req.query.role === 'cashier'
        ? req.query.role
        : undefined;
    res.json({ items: workshopRepo.listTeam(req.auth!.user.workshopId, role) });
  });

  router.post('/', requireRole('owner'), (req, res) => {
    const body = parseBody(teamCreateSchema, req.body);
    const member = workshopRepo.createTeamMember(req.auth!.user.workshopId, body);
    auditRepo.log({
      workshopId: req.auth!.user.workshopId,
      userId: req.auth!.user.id,
      actorName: req.auth!.user.name,
      action: 'team.member_created',
      entityType: 'user',
      entityId: member.id,
      details: { email: member.email, role: member.role },
    });
    res.status(201).json({ member });
  });

  router.patch('/:id', requireRole('owner'), (req, res) => {
    const id = parsePositiveInt(req.params.id, 'user id');
    const body = parseBody(teamUpdateSchema, req.body);
    const member = workshopRepo.updateTeamMember(req.auth!.user.workshopId, id, body);
    auditRepo.log({
      workshopId: req.auth!.user.workshopId,
      userId: req.auth!.user.id,
      actorName: req.auth!.user.name,
      action: 'team.member_updated',
      entityType: 'user',
      entityId: member.id,
      details: { role: member.role, is_active: member.is_active === 1 },
    });
    res.json({ member });
  });

  router.post('/:id/reset-password', requireRole('owner'), (req, res) => {
    const id = parsePositiveInt(req.params.id, 'user id');
    const body = parseBody(resetPasswordSchema, req.body);
    workshopRepo.resetTeamPassword(req.auth!.user.workshopId, id, body.password);
    auditRepo.log({
      workshopId: req.auth!.user.workshopId,
      userId: req.auth!.user.id,
      actorName: req.auth!.user.name,
      action: 'team.password_reset',
      entityType: 'user',
      entityId: id,
    });
    res.json({ ok: true });
  });

  return router;
}

export function createSettingsRoutes(db: DatabaseDriver) {
  const router = Router();
  const workshopRepo = createWorkshopRepo(db);
  const auditRepo = createAuditRepo(db);

  router.use(requireAuth);

  router.get('/', (req, res) => {
    const workshop = workshopRepo.getWorkshop(req.auth!.user.workshopId);
    const paymentMethods = workshopRepo.listPaymentMethods(req.auth!.user.workshopId, false);
    res.json({
      workshop,
      paymentMethods,
      smtpConfigured: isSmtpConfigured(),
      demoModeAllowed: isDemoModeAllowed(),
    });
  });

  router.patch('/workshop', requireRole('owner'), (req, res) => {
    const body = parseBody(workshopUpdateSchema, req.body);
    let sanitizedLogo: string | null | undefined = undefined;
    if (body.logo_data_url === null || body.logo_data_url === '') {
      sanitizedLogo = null;
    } else if (typeof body.logo_data_url === 'string') {
      sanitizedLogo = validateLogoDataUrl(body.logo_data_url).dataUrl;
    }

    const workshop = workshopRepo.updateWorkshop(req.auth!.user.workshopId, {
      name: body.name,
      city: body.city,
      address: body.address,
      phone: body.phone,
      email: body.email === '' ? null : body.email,
      logo_data_url: sanitizedLogo,
      currency: body.currency?.toUpperCase(),
      timezone: body.timezone,
      operating_hours_json: body.operating_hours
        ? JSON.stringify(body.operating_hours)
        : undefined,
      weekly_holidays_json: body.weekly_holidays
        ? JSON.stringify(body.weekly_holidays)
        : undefined,
      appointment_slot_minutes: body.appointment_slot_minutes,
      max_concurrent_bookings: body.max_concurrent_bookings,
      tax_label: body.tax_label,
      tax_rate_bps: body.tax_rate_bps,
      job_prefix: body.job_prefix?.toUpperCase(),
      invoice_prefix: body.invoice_prefix?.toUpperCase(),
      estimate_prefix: body.estimate_prefix?.toUpperCase(),
      job_next_number: body.job_next_number,
      invoice_next_number: body.invoice_next_number,
      estimate_next_number: body.estimate_next_number,
      invoice_due_days: body.invoice_due_days,
      brand_tagline: body.brand_tagline,
      ui_language: body.ui_language,
      message_language: body.message_language,
      profile_verified_by_owner:
        body.profile_verified_by_owner === undefined
          ? undefined
          : body.profile_verified_by_owner
            ? 1
            : 0,
      supports_motorcycles:
        body.supports_motorcycles === undefined ? undefined : body.supports_motorcycles ? 1 : 0,
      google_maps_url: body.google_maps_url === '' ? null : body.google_maps_url,
      whatsapp_phone: body.whatsapp_phone === '' ? null : body.whatsapp_phone,
    });
    auditRepo.log({
      workshopId: req.auth!.user.workshopId,
      userId: req.auth!.user.id,
      actorName: req.auth!.user.name,
      action: 'settings.workshop_updated',
      entityType: 'workshop',
      entityId: workshop.id,
    });
    res.json({ workshop });
  });

  router.post('/payment-methods', requireRole('owner'), (req, res) => {
    const body = parseBody(paymentMethodSchema, req.body);
    const method = workshopRepo.createPaymentMethod(req.auth!.user.workshopId, body);
    res.status(201).json({ paymentMethod: method });
  });

  router.patch('/payment-methods/:id', requireRole('owner'), (req, res) => {
    const id = parsePositiveInt(req.params.id, 'payment method id');
    const body = parseBody(
      paymentMethodSchema.omit({ code: true }).partial().extend({ is_active: z.boolean().optional() }),
      req.body
    );
    const method = workshopRepo.updatePaymentMethod(req.auth!.user.workshopId, id, body);
    res.json({ paymentMethod: method });
  });

  router.get('/audit-logs', requireRole('owner'), (req, res) => {
    const limit = Number(req.query.limit || 60);
    res.json({
      items: auditRepo.list(req.auth!.user.workshopId, Number.isFinite(limit) ? limit : 60),
    });
  });

  router.post('/reset-demo', requireRole('owner'), async (_req, res) => {
    if (!isDemoModeAllowed()) {
      throw new AppError(
        403,
        'DEMO_DISABLED',
        'Demo reset is disabled in production mode.'
      );
    }
    await resetDemoData(db);
    res.json({ ok: true, message: 'Demo workshop data has been reset cleanly.' });
  });

  return router;
}
