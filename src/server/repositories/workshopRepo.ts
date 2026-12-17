import type { UserRole } from '../../shared/types.js';
import { hashPassword } from '../crypto.js';
import type { DatabaseDriver } from '../db/driver.js';
import { AppError } from '../errors.js';

export interface WorkshopRow {
  id: number;
  name: string;
  city: string;
  address: string;
  phone: string;
  email: string | null;
  logo_data_url: string | null;
  tax_label: string;
  tax_rate_bps: number;
  currency: string;
  timezone: string;
  operating_hours_json: string;
  weekly_holidays_json: string;
  appointment_slot_minutes: number;
  max_concurrent_bookings: number;
  job_prefix: string;
  invoice_prefix: string;
  estimate_prefix: string;
  job_next_number: number;
  invoice_next_number: number;
  estimate_next_number: number;
  invoice_due_days: number;
  onboarding_completed: number;
  is_demo: number;
  brand_tagline: string;
  ui_language: 'en' | 'ur';
  message_language: 'en' | 'ur';
  profile_verified_by_owner: number;
  supports_motorcycles: number;
  whatsapp_templates_json: string | null;
  google_maps_url: string | null;
  whatsapp_phone: string | null;
  pilot_mode_enabled: number;
  staff_accounts_approved: number;
  permissions_verified: number;
  owner_activation_approved_at: string | null;
  owner_activation_approved_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface PaymentMethodRow {
  id: number;
  workshop_id: number;
  code: string;
  name: string;
  instructions: string | null;
  is_active: number;
  created_at: string;
}

export interface TeamMemberRow {
  id: number;
  workshop_id: number;
  name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export function createWorkshopRepo(db: DatabaseDriver) {
  return {
    getWorkshop(workshopId: number): WorkshopRow {
      const row = db.get<WorkshopRow>('SELECT * FROM workshops WHERE id = ?', [workshopId]);
      if (!row) {
        throw new AppError(404, 'WORKSHOP_NOT_FOUND', 'Workshop record not found.');
      }
      return row;
    },

    getFirstWorkshop(): WorkshopRow | undefined {
      return db.get<WorkshopRow>('SELECT * FROM workshops ORDER BY id ASC LIMIT 1');
    },

    updateWorkshop(
      workshopId: number,
      input: Partial<{
        name: string;
        city: string;
        address: string;
        phone: string;
        email: string | null;
        logo_data_url: string | null;
        currency: string;
        timezone: string;
        operating_hours_json: string;
        weekly_holidays_json: string;
        appointment_slot_minutes: number;
        max_concurrent_bookings: number;
        tax_label: string;
        tax_rate_bps: number;
        job_prefix: string;
        invoice_prefix: string;
        estimate_prefix: string;
        job_next_number: number;
        invoice_next_number: number;
        estimate_next_number: number;
        invoice_due_days: number;
        brand_tagline: string;
        ui_language: 'en' | 'ur';
        message_language: 'en' | 'ur';
        profile_verified_by_owner: number;
        supports_motorcycles: number;
        whatsapp_templates_json: string | null;
        google_maps_url: string | null;
        whatsapp_phone: string | null;
        pilot_mode_enabled: number;
        staff_accounts_approved: number;
        permissions_verified: number;
        owner_activation_approved_at: string | null;
        owner_activation_approved_by: string | null;
      }>
    ): WorkshopRow {
      const existing = this.getWorkshop(workshopId);
      db.run(
        `UPDATE workshops
         SET name = ?, city = ?, address = ?, phone = ?, email = ?, logo_data_url = ?,
             currency = ?, timezone = ?, operating_hours_json = ?, weekly_holidays_json = ?,
             appointment_slot_minutes = ?, max_concurrent_bookings = ?,
             tax_label = ?, tax_rate_bps = ?, job_prefix = ?,
             invoice_prefix = ?, estimate_prefix = ?,
             job_next_number = ?, invoice_next_number = ?, estimate_next_number = ?,
             invoice_due_days = ?,
             brand_tagline = ?, ui_language = ?, message_language = ?,
             profile_verified_by_owner = ?, supports_motorcycles = ?, whatsapp_templates_json = ?,
             google_maps_url = ?, whatsapp_phone = ?,
             pilot_mode_enabled = ?, staff_accounts_approved = ?, permissions_verified = ?,
             owner_activation_approved_at = ?, owner_activation_approved_by = ?,
             updated_at = datetime('now')
         WHERE id = ?`,
        [
          input.name ?? existing.name,
          input.city ?? existing.city,
          input.address ?? existing.address,
          input.phone ?? existing.phone,
          input.email === undefined ? existing.email : input.email,
          input.logo_data_url === undefined ? existing.logo_data_url : input.logo_data_url,
          input.currency ?? existing.currency,
          input.timezone ?? existing.timezone,
          input.operating_hours_json ?? existing.operating_hours_json,
          input.weekly_holidays_json ?? existing.weekly_holidays_json,
          input.appointment_slot_minutes ?? existing.appointment_slot_minutes,
          input.max_concurrent_bookings ?? existing.max_concurrent_bookings,
          input.tax_label ?? existing.tax_label,
          input.tax_rate_bps ?? existing.tax_rate_bps,
          input.job_prefix ?? existing.job_prefix,
          input.invoice_prefix ?? existing.invoice_prefix,
          input.estimate_prefix ?? existing.estimate_prefix,
          input.job_next_number ?? existing.job_next_number,
          input.invoice_next_number ?? existing.invoice_next_number,
          input.estimate_next_number ?? existing.estimate_next_number,
          input.invoice_due_days ?? existing.invoice_due_days,
          input.brand_tagline ?? existing.brand_tagline,
          input.ui_language ?? existing.ui_language,
          input.message_language ?? existing.message_language,
          input.profile_verified_by_owner ?? existing.profile_verified_by_owner,
          input.supports_motorcycles ?? existing.supports_motorcycles,
          input.whatsapp_templates_json === undefined
            ? existing.whatsapp_templates_json
            : input.whatsapp_templates_json,
          input.google_maps_url === undefined ? existing.google_maps_url : input.google_maps_url,
          input.whatsapp_phone === undefined ? existing.whatsapp_phone : input.whatsapp_phone,
          input.pilot_mode_enabled ?? existing.pilot_mode_enabled,
          input.staff_accounts_approved ?? existing.staff_accounts_approved,
          input.permissions_verified ?? existing.permissions_verified,
          input.owner_activation_approved_at === undefined
            ? existing.owner_activation_approved_at
            : input.owner_activation_approved_at,
          input.owner_activation_approved_by === undefined
            ? existing.owner_activation_approved_by
            : input.owner_activation_approved_by,
          workshopId,
        ]
      );
      return this.getWorkshop(workshopId);
    },

    listPaymentMethods(workshopId: number, activeOnly = false): PaymentMethodRow[] {
      return db.all<PaymentMethodRow>(
        `SELECT * FROM payment_methods
         WHERE workshop_id = ? ${activeOnly ? 'AND is_active = 1' : ''}
         ORDER BY id ASC`,
        [workshopId]
      );
    },

    createPaymentMethod(
      workshopId: number,
      input: { code: string; name: string; instructions?: string | null }
    ): PaymentMethodRow {
      const code = input.code.trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_');
      const existing = db.get<{ id: number }>(
        'SELECT id FROM payment_methods WHERE workshop_id = ? AND code = ?',
        [workshopId, code]
      );
      if (existing) {
        throw new AppError(409, 'DUPLICATE_PAYMENT_METHOD', `Payment method "${code}" already exists.`);
      }
      const res = db.run(
        `INSERT INTO payment_methods (workshop_id, code, name, instructions, is_active)
         VALUES (?, ?, ?, ?, 1)`,
        [workshopId, code, input.name.trim(), input.instructions ?? null]
      );
      return db.get<PaymentMethodRow>('SELECT * FROM payment_methods WHERE id = ?', [
        Number(res.lastInsertRowid),
      ])!;
    },

    updatePaymentMethod(
      workshopId: number,
      id: number,
      input: Partial<{ name: string; instructions: string | null; is_active: boolean }>
    ): PaymentMethodRow {
      const existing = db.get<PaymentMethodRow>(
        'SELECT * FROM payment_methods WHERE id = ? AND workshop_id = ?',
        [id, workshopId]
      );
      if (!existing) {
        throw new AppError(404, 'PAYMENT_METHOD_NOT_FOUND', 'Payment method not found.');
      }
      db.run(
        `UPDATE payment_methods
         SET name = ?, instructions = ?, is_active = ?
         WHERE id = ? AND workshop_id = ?`,
        [
          input.name ?? existing.name,
          input.instructions === undefined ? existing.instructions : input.instructions,
          input.is_active === undefined ? existing.is_active : input.is_active ? 1 : 0,
          id,
          workshopId,
        ]
      );
      return db.get<PaymentMethodRow>('SELECT * FROM payment_methods WHERE id = ?', [id])!;
    },

    listTeam(workshopId: number, roleFilter?: UserRole): TeamMemberRow[] {
      if (roleFilter) {
        return db.all<TeamMemberRow>(
          `SELECT id, workshop_id, name, email, phone, role, is_active, created_at, updated_at
           FROM users
           WHERE workshop_id = ? AND role = ?
           ORDER BY is_active DESC, name ASC`,
          [workshopId, roleFilter]
        );
      }
      return db.all<TeamMemberRow>(
        `SELECT id, workshop_id, name, email, phone, role, is_active, created_at, updated_at
         FROM users
         WHERE workshop_id = ?
         ORDER BY is_active DESC, name ASC`,
        [workshopId]
      );
    },

    createTeamMember(
      workshopId: number,
      input: {
        name: string;
        email: string;
        phone?: string | null;
        role: UserRole;
        password: string;
      }
    ): TeamMemberRow {
      const email = input.email.trim().toLowerCase();
      const dup = db.get<{ id: number }>('SELECT id FROM users WHERE lower(email) = ?', [email]);
      if (dup) {
        throw new AppError(409, 'DUPLICATE_EMAIL', 'A user with this email already exists.');
      }
      const res = db.run(
        `INSERT INTO users (workshop_id, name, email, phone, role, password_hash, is_active)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
        [
          workshopId,
          input.name.trim(),
          email,
          input.phone ?? null,
          input.role,
          hashPassword(input.password),
        ]
      );
      return db.get<TeamMemberRow>(
        `SELECT id, workshop_id, name, email, phone, role, is_active, created_at, updated_at
         FROM users WHERE id = ?`,
        [Number(res.lastInsertRowid)]
      )!;
    },

    updateTeamMember(
      workshopId: number,
      userId: number,
      input: Partial<{ name: string; phone: string | null; role: UserRole; is_active: boolean }>
    ): TeamMemberRow {
      const existing = db.get<TeamMemberRow>(
        `SELECT id, workshop_id, name, email, phone, role, is_active, created_at, updated_at
         FROM users WHERE id = ? AND workshop_id = ?`,
        [userId, workshopId]
      );
      if (!existing) {
        throw new AppError(404, 'USER_NOT_FOUND', 'Team member not found.');
      }

      const nextRole = input.role ?? existing.role;
      const nextActive = input.is_active === undefined ? existing.is_active : input.is_active ? 1 : 0;
      const wasActiveOwner = existing.role === 'owner' && existing.is_active === 1;
      const staysActiveOwner = nextRole === 'owner' && nextActive === 1;

      if (wasActiveOwner && !staysActiveOwner) {
        const otherOwners = db.get<{ cnt: number }>(
          `SELECT COUNT(*) AS cnt
           FROM users
           WHERE workshop_id = ? AND role = 'owner' AND is_active = 1 AND id != ?`,
          [workshopId, userId]
        );
        if ((otherOwners?.cnt ?? 0) === 0) {
          throw new AppError(
            409,
            'LAST_OWNER_REQUIRED',
            'At least one active Owner account must remain in the workshop.'
          );
        }
      }

      db.run(
        `UPDATE users
         SET name = ?, phone = ?, role = ?, is_active = ?, updated_at = datetime('now')
         WHERE id = ? AND workshop_id = ?`,
        [
          input.name ?? existing.name,
          input.phone === undefined ? existing.phone : input.phone,
          nextRole,
          nextActive,
          userId,
          workshopId,
        ]
      );
      if (nextActive === 0) {
        db.run(
          `UPDATE sessions SET revoked_at = COALESCE(revoked_at, datetime('now')) WHERE user_id = ?`,
          [userId]
        );
      }
      return db.get<TeamMemberRow>(
        `SELECT id, workshop_id, name, email, phone, role, is_active, created_at, updated_at
         FROM users WHERE id = ?`,
        [userId]
      )!;
    },

    resetTeamPassword(workshopId: number, userId: number, newPassword: string): void {
      const existing = db.get<{ id: number }>(
        'SELECT id FROM users WHERE id = ? AND workshop_id = ?',
        [userId, workshopId]
      );
      if (!existing) {
        throw new AppError(404, 'USER_NOT_FOUND', 'Team member not found.');
      }
      db.run(
        `UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`,
        [hashPassword(newPassword), userId]
      );
      db.run(
        `UPDATE sessions SET revoked_at = COALESCE(revoked_at, datetime('now')) WHERE user_id = ?`,
        [userId]
      );
    },
  };
}
