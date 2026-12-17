import type { AppointmentStatus, VehicleType } from '../../shared/types.js';
import type { DatabaseDriver, SqlParam } from '../db/driver.js';
import { AppError } from '../errors.js';

export interface AppointmentRow {
  id: number;
  workshop_id: number;
  customer_id: number | null;
  vehicle_id: number | null;
  assigned_mechanic_id: number | null;
  service_id: number | null;
  service_type: string;
  customer_name: string;
  customer_phone: string;
  customer_email: string | null;
  vehicle_summary: string;
  vehicle_type: VehicleType;
  scheduled_start: string;
  scheduled_end: string;
  expected_completion_at: string | null;
  status: AppointmentStatus;
  is_walk_in: number;
  source: 'staff' | 'walk_in' | 'public_web';
  notes: string | null;
  job_card_id: number | null;
  created_by_user_id: number | null;
  created_at: string;
  updated_at: string;
  mechanic_name?: string | null;
  job_number?: string | null;
}

export function createAppointmentRepo(db: DatabaseDriver) {
  function assertNoMechanicConflict(
    workshopId: number,
    mechanicId: number | null | undefined,
    startIso: string,
    endIso: string,
    excludeId?: number
  ): void {
    if (!mechanicId) {
      return;
    }
    const conflict = db.get<{
      id: number;
      customer_name: string;
      vehicle_summary: string;
      scheduled_start: string;
      scheduled_end: string;
    }>(
      `SELECT id, customer_name, vehicle_summary, scheduled_start, scheduled_end
       FROM appointments
       WHERE workshop_id = ?
         AND assigned_mechanic_id = ?
         AND status NOT IN ('cancelled', 'no_show', 'completed', 'converted')
         AND id != ?
         AND scheduled_start < ?
         AND scheduled_end > ?
       LIMIT 1`,
      [workshopId, mechanicId, excludeId ?? -1, endIso, startIso]
    );
    if (conflict) {
      throw new AppError(
        409,
        'BOOKING_CONFLICT',
        `Mechanic already has an overlapping booking (${conflict.customer_name} · ${conflict.vehicle_summary}) during this slot.`,
        { conflict }
      );
    }
  }

  return {
    list(
      workshopId: number,
      opts?: {
        from?: string;
        to?: string;
        status?: AppointmentStatus;
        mechanicId?: number;
        search?: string;
      }
    ): AppointmentRow[] {
      const conditions: string[] = ['a.workshop_id = ?'];
      const params: SqlParam[] = [workshopId];

      if (opts?.from) {
        conditions.push('a.scheduled_end >= ?');
        params.push(opts.from);
      }
      if (opts?.to) {
        conditions.push('a.scheduled_start <= ?');
        params.push(opts.to);
      }
      if (opts?.status) {
        conditions.push('a.status = ?');
        params.push(opts.status);
      }
      if (opts?.mechanicId) {
        conditions.push('a.assigned_mechanic_id = ?');
        params.push(opts.mechanicId);
      }
      if (opts?.search?.trim()) {
        const q = `%${opts.search.trim()}%`;
        conditions.push(
          '(a.customer_name LIKE ? OR a.customer_phone LIKE ? OR a.vehicle_summary LIKE ? OR a.service_type LIKE ?)'
        );
        params.push(q, q, q, q);
      }

      return db.all<AppointmentRow>(
        `SELECT a.*, u.name AS mechanic_name, j.job_number
         FROM appointments a
         LEFT JOIN users u ON u.id = a.assigned_mechanic_id
         LEFT JOIN job_cards j ON j.id = a.job_card_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY a.scheduled_start ASC`,
        params
      );
    },

    getById(workshopId: number, appointmentId: number): AppointmentRow {
      const row = db.get<AppointmentRow>(
        `SELECT a.*, u.name AS mechanic_name, j.job_number
         FROM appointments a
         LEFT JOIN users u ON u.id = a.assigned_mechanic_id
         LEFT JOIN job_cards j ON j.id = a.job_card_id
         WHERE a.id = ? AND a.workshop_id = ?`,
        [appointmentId, workshopId]
      );
      if (!row) {
        throw new AppError(404, 'APPOINTMENT_NOT_FOUND', 'Appointment not found.');
      }
      return row;
    },

    create(
      workshopId: number,
      input: {
        customer_id?: number | null;
        vehicle_id?: number | null;
        assigned_mechanic_id?: number | null;
        service_id?: number | null;
        service_type: string;
        customer_name?: string;
        customer_phone?: string;
        customer_email?: string | null;
        vehicle_summary?: string;
        vehicle_type?: VehicleType;
        scheduled_start: string;
        scheduled_end?: string;
        expected_completion_at?: string | null;
        status?: AppointmentStatus;
        is_walk_in?: boolean;
        source?: 'staff' | 'walk_in' | 'public_web';
        notes?: string | null;
      },
      actorUserId?: number | null
    ): AppointmentRow {
      const startMs = new Date(input.scheduled_start).getTime();
      if (Number.isNaN(startMs)) {
        throw new AppError(400, 'INVALID_DATE', 'Invalid scheduled_start timestamp.');
      }
      const startIso = new Date(startMs).toISOString();

      let estimatedMinutes = 60;
      let serviceType = input.service_type.trim();
      if (input.service_id) {
        const svc = db.get<{ name: string; estimated_minutes: number }>(
          'SELECT name, estimated_minutes FROM services_catalog WHERE id = ? AND workshop_id = ?',
          [input.service_id, workshopId]
        );
        if (svc) {
          estimatedMinutes = svc.estimated_minutes;
          if (!serviceType) {
            serviceType = svc.name;
          }
        }
      }

      const endIso = input.scheduled_end
        ? new Date(input.scheduled_end).toISOString()
        : new Date(startMs + estimatedMinutes * 60 * 1000).toISOString();

      if (new Date(endIso).getTime() <= startMs) {
        throw new AppError(
          400,
          'INVALID_TIME_RANGE',
          'Appointment end time must be after start time.'
        );
      }

      let customerName = input.customer_name?.trim() ?? '';
      let customerPhone = input.customer_phone?.trim() ?? '';
      let customerEmail = input.customer_email?.trim() || null;
      if (input.customer_id) {
        const c = db.get<{ name: string; phone: string; email: string | null }>(
          'SELECT name, phone, email FROM customers WHERE id = ? AND workshop_id = ?',
          [input.customer_id, workshopId]
        );
        if (!c) {
          throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Selected customer not found.');
        }
        if (!customerName) customerName = c.name;
        if (!customerPhone) customerPhone = c.phone;
        if (!customerEmail) customerEmail = c.email;
      }

      let vehicleSummary = input.vehicle_summary?.trim() ?? '';
      let vehicleType: VehicleType = input.vehicle_type ?? 'car';
      if (input.vehicle_id) {
        const v = db.get<{
          registration_number: string;
          make: string;
          model: string;
          vehicle_type: VehicleType;
        }>(
          'SELECT registration_number, make, model, vehicle_type FROM vehicles WHERE id = ? AND workshop_id = ?',
          [input.vehicle_id, workshopId]
        );
        if (!v) {
          throw new AppError(404, 'VEHICLE_NOT_FOUND', 'Selected vehicle not found.');
        }
        if (!vehicleSummary) {
          vehicleSummary = `${v.make} ${v.model} (${v.registration_number})`;
        }
        vehicleType = v.vehicle_type;
      }

      if (!customerName || !customerPhone || !vehicleSummary) {
        throw new AppError(
          400,
          'MISSING_BOOKING_INFO',
          'Customer name, phone, and vehicle details are required.'
        );
      }

      if (input.assigned_mechanic_id) {
        const mech = db.get<{ id: number }>(
          'SELECT id FROM users WHERE id = ? AND workshop_id = ? AND is_active = 1',
          [input.assigned_mechanic_id, workshopId]
        );
        if (!mech) {
          throw new AppError(404, 'MECHANIC_NOT_FOUND', 'Assigned mechanic does not belong to this workshop.');
        }
      }
      assertNoMechanicConflict(workshopId, input.assigned_mechanic_id, startIso, endIso);

      const source = input.source ?? (input.is_walk_in ? 'walk_in' : 'staff');
      const status: AppointmentStatus =
        input.status ?? (source === 'public_web' ? 'requested' : input.is_walk_in ? 'arrived' : 'confirmed');

      const res = db.run(
        `INSERT INTO appointments (
          workshop_id, customer_id, vehicle_id, assigned_mechanic_id, service_id,
          service_type, customer_name, customer_phone, customer_email,
          vehicle_summary, vehicle_type, scheduled_start, scheduled_end,
          expected_completion_at, status, is_walk_in, source, notes, created_by_user_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          workshopId,
          input.customer_id ?? null,
          input.vehicle_id ?? null,
          input.assigned_mechanic_id ?? null,
          input.service_id ?? null,
          serviceType,
          customerName,
          customerPhone,
          customerEmail,
          vehicleSummary,
          vehicleType,
          startIso,
          endIso,
          input.expected_completion_at ?? endIso,
          status,
          input.is_walk_in ? 1 : 0,
          source,
          input.notes?.trim() || null,
          actorUserId ?? null,
        ]
      );

      return this.getById(workshopId, Number(res.lastInsertRowid));
    },

    update(
      workshopId: number,
      appointmentId: number,
      input: Partial<{
        assigned_mechanic_id: number | null;
        service_type: string;
        scheduled_start: string;
        scheduled_end: string;
        expected_completion_at: string | null;
        status: AppointmentStatus;
        notes: string | null;
      }>
    ): AppointmentRow {
      const existing = this.getById(workshopId, appointmentId);
      const nextMechanicId =
        input.assigned_mechanic_id === undefined
          ? existing.assigned_mechanic_id
          : input.assigned_mechanic_id;
      if (nextMechanicId) {
        const mech = db.get<{ id: number }>(
          'SELECT id FROM users WHERE id = ? AND workshop_id = ? AND is_active = 1',
          [nextMechanicId, workshopId]
        );
        if (!mech) {
          throw new AppError(404, 'MECHANIC_NOT_FOUND', 'Assigned mechanic does not belong to this workshop.');
        }
      }
      const nextStart = input.scheduled_start
        ? new Date(input.scheduled_start).toISOString()
        : existing.scheduled_start;
      const nextEnd = input.scheduled_end
        ? new Date(input.scheduled_end).toISOString()
        : existing.scheduled_end;
      const nextStatus = input.status ?? existing.status;

      if (new Date(nextEnd).getTime() <= new Date(nextStart).getTime()) {
        throw new AppError(400, 'INVALID_TIME_RANGE', 'End time must be after start time.');
      }

      if (!['cancelled', 'no_show', 'completed', 'converted'].includes(nextStatus)) {
        assertNoMechanicConflict(workshopId, nextMechanicId, nextStart, nextEnd, appointmentId);
      }

      db.run(
        `UPDATE appointments
         SET assigned_mechanic_id = ?, service_type = ?, scheduled_start = ?,
             scheduled_end = ?, expected_completion_at = ?, status = ?, notes = ?,
             updated_at = datetime('now')
         WHERE id = ? AND workshop_id = ?`,
        [
          nextMechanicId,
          input.service_type?.trim() ?? existing.service_type,
          nextStart,
          nextEnd,
          input.expected_completion_at === undefined
            ? existing.expected_completion_at
            : input.expected_completion_at,
          nextStatus,
          input.notes === undefined ? existing.notes : input.notes,
          appointmentId,
          workshopId,
        ]
      );
      return this.getById(workshopId, appointmentId);
    },

    remove(workshopId: number, appointmentId: number): void {
      const existing = this.getById(workshopId, appointmentId);
      if (existing.job_card_id) {
        throw new AppError(
          409,
          'APPOINTMENT_CONVERTED',
          'Converted appointments cannot be deleted.'
        );
      }
      db.run('DELETE FROM appointments WHERE id = ? AND workshop_id = ?', [
        appointmentId,
        workshopId,
      ]);
    },
  };
}
