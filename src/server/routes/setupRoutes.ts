import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { pkrToPaisa } from '../../shared/money.js';
import { ensureDefaultAutomationRules } from '../automation/engine.js';
import { getCookieSecure, getSessionTtlHours, isDemoModeAllowed } from '../config.js';
import { hashPassword } from '../crypto.js';
import type { DatabaseDriver } from '../db/driver.js';
import { AppError } from '../errors.js';
import { getCookieName } from '../middleware/auth.js';
import {
  issueCsrfCookie,
  strongPasswordSchema,
  validateLogoDataUrl,
} from '../middleware/security.js';
import { parseBody } from '../middleware/validate.js';
import { createAuditRepo } from '../repositories/auditRepo.js';
import { createAuthRepo } from '../repositories/authRepo.js';
import { createWorkshopRepo } from '../repositories/workshopRepo.js';

const dayHoursSchema = z.object({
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

const setupInitializeSchema = z.object({
  workshop: z.object({
    name: z.string().trim().min(2).max(140),
    city: z.string().trim().min(2).max(80).default('Lahore'),
    address: z.string().trim().min(4).max(260),
    phone: z.string().trim().min(7).max(30),
    email: z.string().trim().email().nullable().optional().or(z.literal('')),
    logo_data_url: z.string().nullable().optional(),
    currency: z.string().trim().min(3).max(8).default('PKR'),
    timezone: z.string().trim().min(3).max(60).default('Asia/Karachi'),
    tax_label: z.string().trim().min(1).max(40).default('PST'),
    tax_rate_bps: z.number().int().min(0).max(10000).default(1600),
    job_prefix: z.string().trim().min(1).max(10).default('JC'),
    invoice_prefix: z.string().trim().min(1).max(10).default('INV'),
    estimate_prefix: z.string().trim().min(1).max(10).default('EST'),
    job_next_number: z.number().int().min(1).max(999999).default(1),
    invoice_next_number: z.number().int().min(1).max(999999).default(1),
    estimate_next_number: z.number().int().min(1).max(999999).default(1),
    invoice_due_days: z.number().int().min(0).max(365).default(7),
    appointment_slot_minutes: z.number().int().min(15).max(480).default(60),
    max_concurrent_bookings: z.number().int().min(1).max(50).default(3),
    operating_hours: z.record(weekdayEnum, dayHoursSchema).optional(),
    weekly_holidays: z.array(weekdayEnum).max(7).default(['sunday']),
    brand_tagline: z.string().trim().min(2).max(120).default('Powered by GarageFlow'),
    ui_language: z.enum(['en', 'ur']).default('en'),
    message_language: z.enum(['en', 'ur']).default('en'),
    supports_motorcycles: z.boolean().default(false),
    profile_verified_by_owner: z.boolean().default(true),
  }),
  owner: z.object({
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().email(),
    phone: z.string().trim().max(30).nullable().optional(),
    password: strongPasswordSchema,
  }),
  staff: z
    .array(
      z.object({
        name: z.string().trim().min(2).max(120),
        email: z.string().trim().email(),
        phone: z.string().trim().max(30).nullable().optional(),
        role: z.enum(['service_advisor', 'mechanic', 'cashier']),
        password: strongPasswordSchema,
      })
    )
    .max(20)
    .default([]),
  starterServiceCategories: z
    .array(
      z.enum([
        'Periodic Maintenance',
        'Motorcycle Service',
        'Brakes',
        'Diagnostics',
        'AC & Cooling',
        'Suspension',
      ])
    )
    .default(['Periodic Maintenance', 'Motorcycle Service', 'Brakes']),
  starterInventoryCategories: z
    .array(z.enum(['Lubricants', 'Filters', 'Brakes', 'Ignition']))
    .default(['Lubricants', 'Filters']),
});

const DEFAULT_HOURS = {
  monday: { open: '09:00', close: '19:00' },
  tuesday: { open: '09:00', close: '19:00' },
  wednesday: { open: '09:00', close: '19:00' },
  thursday: { open: '09:00', close: '19:00' },
  friday: { open: '09:00', close: '19:00' },
  saturday: { open: '09:00', close: '19:00' },
  sunday: { open: '09:00', close: '19:00' },
};

const STARTER_SERVICES: Record<
  string,
  Array<{ name: string; vehicle_type: 'car' | 'motorcycle' | 'both'; pkr: number; minutes: number }>
> = {
  'Periodic Maintenance': [
    { name: 'Engine Oil & Filter Replacement', vehicle_type: 'car', pkr: 1500, minutes: 60 },
  ],
  'Motorcycle Service': [
    { name: 'Motorcycle Tuning & Oil Change', vehicle_type: 'motorcycle', pkr: 700, minutes: 45 },
  ],
  Brakes: [
    { name: 'Brake Pad Inspection & Replacement', vehicle_type: 'both', pkr: 2000, minutes: 75 },
  ],
  Diagnostics: [
    { name: 'Computerized EFI Scanning & Tune-Up', vehicle_type: 'car', pkr: 2000, minutes: 60 },
  ],
  'AC & Cooling': [
    { name: 'AC Gas Service & Leak Inspection', vehicle_type: 'car', pkr: 2500, minutes: 90 },
  ],
  Suspension: [
    { name: 'Suspension & Wheel Alignment Check', vehicle_type: 'car', pkr: 3000, minutes: 90 },
  ],
};

const STARTER_INVENTORY: Record<
  string,
  Array<{ sku: string; name: string; compat: string; unit: string; cost: number; sell: number }>
> = {
  Lubricants: [
    {
      sku: 'OIL-20W50-STARTER',
      name: '4T Motorcycle Engine Oil (1L)',
      compat: '70cc / 125cc / 150cc Motorcycles',
      unit: 'bottle',
      cost: 900,
      sell: 1200,
    },
    {
      sku: 'OIL-5W30-STARTER',
      name: 'Synthetic Motor Oil 5W-30 (4L)',
      compat: 'Cars',
      unit: 'can',
      cost: 6500,
      sell: 8200,
    },
  ],
  Filters: [
    {
      sku: 'FLT-OIL-STD',
      name: 'Standard Spin-On Oil Filter',
      compat: 'Cars',
      unit: 'pcs',
      cost: 950,
      sell: 1400,
    },
  ],
  Brakes: [
    {
      sku: 'BRK-PAD-STD',
      name: 'Front Disc Brake Pad Set',
      compat: 'Cars',
      unit: 'set',
      cost: 4200,
      sell: 6000,
    },
  ],
  Ignition: [
    {
      sku: 'SPK-PLUG-STD',
      name: 'Standard Spark Plug',
      compat: 'Universal',
      unit: 'pcs',
      cost: 450,
      sell: 700,
    },
  ],
};

export function createSetupRoutes(db: DatabaseDriver, setupLimiter: RequestHandler) {
  const router = Router();
  const workshopRepo = createWorkshopRepo(db);
  const authRepo = createAuthRepo(db);
  const auditRepo = createAuditRepo(db);

  router.get('/status', (_req, res) => {
    const first = workshopRepo.getFirstWorkshop();
    res.json({
      needsSetup: !first,
      demoModeEnabled: isDemoModeAllowed(),
      isDemoWorkshop: Boolean(first?.is_demo === 1),
      workshopName: first?.name ?? null,
    });
  });

  router.post('/initialize', setupLimiter, (req, res) => {
    const body = parseBody(setupInitializeSchema, req.body);

    let cleanLogo: string | null = null;
    if (body.workshop.logo_data_url && body.workshop.logo_data_url.trim()) {
      cleanLogo = validateLogoDataUrl(body.workshop.logo_data_url).dataUrl;
    }

    // Check email uniqueness across owner & initial staff
    const emails = new Set<string>([body.owner.email.trim().toLowerCase()]);
    for (const s of body.staff) {
      const normalized = s.email.trim().toLowerCase();
      if (emails.has(normalized)) {
        throw new AppError(
          409,
          'DUPLICATE_EMAIL',
          `Duplicate email "${normalized}" in onboarding staff list.`
        );
      }
      emails.add(normalized);
    }

    const result = db.transaction(() => {
      const existing = db.get<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM workshops');
      if ((existing?.cnt ?? 0) > 0) {
        throw new AppError(
          409,
          'ALREADY_INITIALIZED',
          'Workshop has already been configured. Please sign in to adjust settings.'
        );
      }

      const wRes = db.run(
        `INSERT INTO workshops (
          name, city, address, phone, email, logo_data_url,
          tax_label, tax_rate_bps, currency, timezone,
          operating_hours_json, weekly_holidays_json,
          appointment_slot_minutes, max_concurrent_bookings,
          job_prefix, invoice_prefix, estimate_prefix,
          job_next_number, invoice_next_number, estimate_next_number,
          invoice_due_days,
          brand_tagline, ui_language, message_language,
          supports_motorcycles, profile_verified_by_owner,
          onboarding_completed, is_demo
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0)`,
        [
          body.workshop.name,
          body.workshop.city,
          body.workshop.address,
          body.workshop.phone,
          body.workshop.email || null,
          cleanLogo,
          body.workshop.tax_label,
          body.workshop.tax_rate_bps,
          body.workshop.currency.toUpperCase(),
          body.workshop.timezone,
          JSON.stringify(body.workshop.operating_hours ?? DEFAULT_HOURS),
          JSON.stringify(body.workshop.weekly_holidays),
          body.workshop.appointment_slot_minutes,
          body.workshop.max_concurrent_bookings,
          body.workshop.job_prefix.toUpperCase(),
          body.workshop.invoice_prefix.toUpperCase(),
          body.workshop.estimate_prefix.toUpperCase(),
          body.workshop.job_next_number,
          body.workshop.invoice_next_number,
          body.workshop.estimate_next_number,
          body.workshop.invoice_due_days,
          body.workshop.brand_tagline,
          body.workshop.ui_language,
          body.workshop.message_language,
          body.workshop.supports_motorcycles ? 1 : 0,
          body.workshop.profile_verified_by_owner ? 1 : 0,
        ]
      );
      const workshopId = Number(wRes.lastInsertRowid);

      // Default practical payment methods for Pakistani workshops
      const defaultMethods = [
        ['cash', 'Cash Counter', 'Payable at workshop counter'],
        ['bank_transfer', 'Bank Transfer (IBFT / Raast)', 'Update bank IBAN in Settings'],
        ['jazzcash', 'JazzCash / Easypaisa', 'Update workshop mobile account in Settings'],
      ];
      for (const [code, name, instructions] of defaultMethods) {
        db.run(
          `INSERT INTO payment_methods (workshop_id, code, name, instructions, is_active)
           VALUES (?, ?, ?, ?, 1)`,
          [workshopId, code, name, instructions]
        );
      }

      // Owner account
      const ownerRes = db.run(
        `INSERT INTO users (workshop_id, name, email, phone, role, password_hash, is_active)
         VALUES (?, ?, ?, ?, 'owner', ?, 1)`,
        [
          workshopId,
          body.owner.name,
          body.owner.email.trim().toLowerCase(),
          body.owner.phone ?? null,
          hashPassword(body.owner.password),
        ]
      );
      const ownerId = Number(ownerRes.lastInsertRowid);

      // Optional initial staff
      for (const staff of body.staff) {
        db.run(
          `INSERT INTO users (workshop_id, name, email, phone, role, password_hash, is_active)
           VALUES (?, ?, ?, ?, ?, ?, 1)`,
          [
            workshopId,
            staff.name,
            staff.email.trim().toLowerCase(),
            staff.phone ?? null,
            staff.role,
            hashPassword(staff.password),
          ]
        );
      }

      // Starter services
      for (const category of body.starterServiceCategories) {
        const rows = STARTER_SERVICES[category] ?? [];
        for (const svc of rows) {
          db.run(
            `INSERT INTO services_catalog (
              workshop_id, name, category, vehicle_type, default_labour_paisa, estimated_minutes, is_active
            ) VALUES (?, ?, ?, ?, ?, ?, 1)`,
            [workshopId, svc.name, category, svc.vehicle_type, pkrToPaisa(svc.pkr), svc.minutes]
          );
        }
      }

      // Starter inventory items (qty 0 initial catalog entries so owner enters opening stock accurately)
      for (const category of body.starterInventoryCategories) {
        const rows = STARTER_INVENTORY[category] ?? [];
        for (const item of rows) {
          db.run(
            `INSERT INTO inventory_items (
              workshop_id, sku, name, category, vehicle_compatibility, unit,
              purchase_cost_paisa, selling_price_paisa, quantity_on_hand, reorder_level, is_active
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 5, 1)`,
            [
              workshopId,
              item.sku,
              item.name,
              category,
              item.compat,
              item.unit,
              pkrToPaisa(item.cost),
              pkrToPaisa(item.sell),
            ]
          );
        }
      }

      ensureDefaultAutomationRules(db, workshopId);
      db.run(
        `INSERT INTO backup_configs (workshop_id, is_enabled, schedule_hour_pkt, retention_days)
         VALUES (?, 1, 2, 30)`,
        [workshopId]
      );

      return { workshopId, ownerId };
    });

    const authUser = {
      id: result.ownerId,
      workshopId: result.workshopId,
      name: body.owner.name,
      email: body.owner.email.trim().toLowerCase(),
      phone: body.owner.phone ?? null,
      role: 'owner' as const,
      isActive: true,
    };

    const session = authRepo.createSession(authUser.id, getSessionTtlHours(), {
      userAgent: req.get('user-agent') ?? null,
      ipAddress: req.ip ?? null,
    });
    res.cookie(getCookieName(), session.rawToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: getCookieSecure(),
      expires: new Date(session.expiresAt),
      path: '/',
    });
    const csrfToken = issueCsrfCookie(res);

    auditRepo.log({
      workshopId: result.workshopId,
      userId: authUser.id,
      actorName: authUser.name,
      action: 'workshop.onboarded',
      entityType: 'workshop',
      entityId: result.workshopId,
      details: { staffCreated: body.staff.length },
    });

    const workshop = workshopRepo.getWorkshop(result.workshopId);
    res.status(201).json({ user: authUser, workshop, csrfToken });
  });

  return router;
}
