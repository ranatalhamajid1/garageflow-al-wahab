import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { karachiWeekdayAndMinutes, normalizePakistanPhoneForWhatsApp } from '../../shared/time.js';
import type { DatabaseDriver } from '../db/driver.js';
import { AppError } from '../errors.js';
import { validateLogoDataUrl } from '../middleware/security.js';
import { parseBody } from '../middleware/validate.js';
import { createAppointmentRepo } from '../repositories/appointmentRepo.js';
import { createAuditRepo } from '../repositories/auditRepo.js';
import { createEstimateRepo } from '../repositories/estimateRepo.js';
import { createServiceRepo } from '../repositories/serviceRepo.js';
import { createWorkshopRepo } from '../repositories/workshopRepo.js';

const publicBookingSchema = z.object({
  customer_name: z.string().trim().min(2).max(120),
  customer_phone: z.string().trim().min(7).max(30),
  customer_email: z.string().trim().email().optional().or(z.literal('')),
  vehicle_summary: z.string().trim().min(2).max(160),
  vehicle_type: z.enum(['car', 'motorcycle', 'other']).default('car'),
  service_id: z.number().int().positive().nullable().optional(),
  service_type: z.string().trim().min(2).max(120),
  scheduled_start: z.string().min(10),
  notes: z.string().trim().max(1000).nullable().optional(),
  website: z.string().max(200).optional(),
});

const respondEstimateSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  feedback: z.string().trim().max(1000).nullable().optional(),
});

function parseHhMmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((n) => Number.parseInt(n, 10));
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h * 60 + m;
}

function safeJsonParse<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function createPublicRoutes(
  db: DatabaseDriver,
  publicLimiter: RequestHandler,
  publicBookingLimiter: RequestHandler = publicLimiter
) {
  const router = Router();
  const workshopRepo = createWorkshopRepo(db);
  const serviceRepo = createServiceRepo(db);
  const appointmentRepo = createAppointmentRepo(db);
  const estimateRepo = createEstimateRepo(db);
  const auditRepo = createAuditRepo(db);

  router.get('/workshop', (_req, res) => {
    const workshop = workshopRepo.getFirstWorkshop();
    if (!workshop) {
      res.json({ workshop: null, services: [] });
      return;
    }
    const services = serviceRepo.list(workshop.id, true);
    res.json({
      workshop: {
        name: workshop.name,
        city: workshop.city,
        address: workshop.address,
        phone: workshop.phone,
        email: workshop.email,
        logo_data_url: workshop.logo_data_url,
        currency: workshop.currency,
        timezone: workshop.timezone,
        operating_hours: safeJsonParse<Record<string, { open: string; close: string }>>(
          workshop.operating_hours_json,
          {}
        ),
        weekly_holidays: safeJsonParse<string[]>(workshop.weekly_holidays_json, ['sunday']),
        appointment_slot_minutes: workshop.appointment_slot_minutes,
        max_concurrent_bookings: workshop.max_concurrent_bookings,
        brand_tagline: workshop.brand_tagline,
        google_maps_url: workshop.google_maps_url ?? null,
        whatsapp_phone: workshop.whatsapp_phone ?? null,
        supports_motorcycles: workshop.supports_motorcycles,
        profile_verified_by_owner: workshop.profile_verified_by_owner,
        is_demo: workshop.is_demo,
      },
      services,
    });
  });

  router.get('/logo', (_req, res) => {
    const workshop = workshopRepo.getFirstWorkshop();
    if (!workshop?.logo_data_url) {
      res.status(404).end();
      return;
    }
    try {
      const validated = validateLogoDataUrl(workshop.logo_data_url);
      res.setHeader('Content-Type', validated.mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'");
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.send(validated.buffer);
    } catch {
      res.status(404).end();
    }
  });

  router.post('/appointments', publicBookingLimiter, (req, res) => {
    const workshop = workshopRepo.getFirstWorkshop();
    if (!workshop) {
      res.status(404).json({ code: 'NO_WORKSHOP', message: 'No active workshop found.' });
      return;
    }
    const body = parseBody(publicBookingSchema, req.body);

    // Honeypot anti-bot field must stay empty
    if (body.website && body.website.trim().length > 0) {
      throw new AppError(400, 'INVALID_SUBMISSION', 'Invalid booking submission.');
    }

    const startDate = new Date(body.scheduled_start);
    const startMs = startDate.getTime();
    if (Number.isNaN(startMs)) {
      throw new AppError(400, 'INVALID_DATE', 'Please choose a valid appointment date and time.');
    }

    const nowMs = Date.now();
    if (startMs < nowMs - 5 * 60 * 1000) {
      throw new AppError(
        400,
        'PAST_APPOINTMENT_TIME',
        'Please select a future appointment date and time.'
      );
    }
    if (startMs > nowMs + 90 * 24 * 60 * 60 * 1000) {
      throw new AppError(
        400,
        'BOOKING_TOO_FAR_AHEAD',
        'Public online bookings can only be scheduled up to 90 days in advance.'
      );
    }

    // Validate against workshop weekly holidays and operating hours in Asia/Karachi
    const { weekday, minutesFromMidnight } = karachiWeekdayAndMinutes(startDate);
    const holidays = safeJsonParse<string[]>(workshop.weekly_holidays_json, ['sunday']);
    if (holidays.includes(weekday)) {
      throw new AppError(
        400,
        'WORKSHOP_CLOSED_HOLIDAY',
        `The workshop is closed on ${weekday.charAt(0).toUpperCase() + weekday.slice(1)}. Please select another day.`
      );
    }

    const hoursMap = safeJsonParse<Record<string, { open: string; close: string }>>(
      workshop.operating_hours_json,
      {}
    );
    const dayHours = hoursMap[weekday];
    if (dayHours) {
      const openMin = parseHhMmToMinutes(dayHours.open);
      const closeMin = parseHhMmToMinutes(dayHours.close);
      if (minutesFromMidnight < openMin || minutesFromMidnight >= closeMin) {
        throw new AppError(
          400,
          'OUTSIDE_OPERATING_HOURS',
          `Selected time is outside workshop operating hours on ${weekday} (${dayHours.open}–${dayHours.close} PKT).`
        );
      }
    }

    // Duplicate phone flood check within +-60 minutes
    const normalizedPhone = normalizePakistanPhoneForWhatsApp(body.customer_phone) || body.customer_phone.replace(/\D+/g, '');
    const windowStartIso = new Date(startMs - 60 * 60 * 1000).toISOString();
    const windowEndIso = new Date(startMs + 60 * 60 * 1000).toISOString();
    const openNearby = db.all<{ id: number; customer_phone: string }>(
      `SELECT id, customer_phone FROM appointments
       WHERE workshop_id = ?
         AND status IN ('requested', 'confirmed', 'arrived')
         AND scheduled_start >= ? AND scheduled_start <= ?`,
      [workshop.id, windowStartIso, windowEndIso]
    );
    const hasDuplicatePhone = openNearby.some((row) => {
      const rowNorm = normalizePakistanPhoneForWhatsApp(row.customer_phone) || row.customer_phone.replace(/\D+/g, '');
      return rowNorm && rowNorm === normalizedPhone;
    });
    if (hasDuplicatePhone) {
      throw new AppError(
        409,
        'DUPLICATE_PUBLIC_BOOKING',
        'A booking request for this phone number already exists near the selected time.'
      );
    }

    // Check slot concurrent capacity
    const slotMinutes = workshop.appointment_slot_minutes || 60;
    const requestedEndIso = new Date(startMs + slotMinutes * 60 * 1000).toISOString();
    const concurrentRow = db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM appointments
       WHERE workshop_id = ?
         AND status NOT IN ('cancelled', 'no_show', 'completed', 'converted')
         AND scheduled_start < ? AND scheduled_end > ?`,
      [workshop.id, requestedEndIso, startDate.toISOString()]
    );
    if ((concurrentRow?.cnt ?? 0) >= (workshop.max_concurrent_bookings || 3)) {
      throw new AppError(
        409,
        'SLOT_CAPACITY_FULL',
        'This time slot is full. Please select another time.'
      );
    }

    const appointment = appointmentRepo.create(workshop.id, {
      customer_name: body.customer_name,
      customer_phone: body.customer_phone,
      customer_email: body.customer_email || null,
      vehicle_summary: body.vehicle_summary,
      vehicle_type: body.vehicle_type,
      service_id: body.service_id ?? null,
      service_type: body.service_type,
      scheduled_start: startDate.toISOString(),
      scheduled_end: requestedEndIso,
      source: 'public_web',
      status: 'requested',
      notes: body.notes ?? null,
    });

    auditRepo.log({
      workshopId: workshop.id,
      actorName: body.customer_name,
      action: 'appointment.public_requested',
      entityType: 'appointment',
      entityId: appointment.id,
      details: { service_type: appointment.service_type, scheduled_start: appointment.scheduled_start },
    });

    res.status(201).json({ appointment });
  });

  router.get('/estimates/:token', publicLimiter, (req, res) => {
    const token = String(req.params.token || '');
    const data = estimateRepo.getPublicByToken(token);
    res.json(data);
  });

  router.post('/estimates/:token/respond', publicLimiter, (req, res) => {
    const token = String(req.params.token || '');
    const body = parseBody(respondEstimateSchema, req.body);
    const updated = estimateRepo.respondByToken(token, body.decision, body.feedback);

    auditRepo.log({
      workshopId: updated.estimate.workshop_id,
      actorName: updated.estimate.customer_name,
      action: `estimate.${body.decision}`,
      entityType: 'estimate',
      entityId: updated.estimate.id,
      details: { jobNumber: updated.estimate.job_number, feedback: body.feedback ?? null },
    });

    res.json(updated);
  });

  return router;
}
