import type { VehicleType } from '../../shared/types.js';
import type { DatabaseDriver, SqlParam } from '../db/driver.js';
import { AppError } from '../errors.js';

export interface VehicleRow {
  id: number;
  workshop_id: number;
  customer_id: number;
  registration_number: string;
  make: string;
  model: string;
  year: number | null;
  vehicle_type: VehicleType;
  engine_details: string | null;
  current_mileage: number;
  color: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  customer_name?: string;
  customer_phone?: string;
  jobs_count?: number;
}

export function createVehicleRepo(db: DatabaseDriver) {
  return {
    list(
      workshopId: number,
      opts?: {
        customerId?: number;
        vehicleType?: VehicleType;
        search?: string;
        page?: number;
        pageSize?: number;
      }
    ): { items: VehicleRow[]; total: number; page: number; pageSize: number } {
      const page = Math.max(1, opts?.page ?? 1);
      const pageSize = Math.min(100, Math.max(1, opts?.pageSize ?? 25));
      const offset = (page - 1) * pageSize;

      const conditions: string[] = ['v.workshop_id = ?'];
      const params: SqlParam[] = [workshopId];

      if (opts?.customerId) {
        conditions.push('v.customer_id = ?');
        params.push(opts.customerId);
      }
      if (opts?.vehicleType) {
        conditions.push('v.vehicle_type = ?');
        params.push(opts.vehicleType);
      }
      if (opts?.search?.trim()) {
        const q = `%${opts.search.trim()}%`;
        conditions.push(
          '(v.registration_number LIKE ? OR v.make LIKE ? OR v.model LIKE ? OR c.name LIKE ? OR c.phone LIKE ?)'
        );
        params.push(q, q, q, q, q);
      }

      const whereSql = conditions.join(' AND ');
      const countRow = db.get<{ total: number }>(
        `SELECT COUNT(*) AS total
         FROM vehicles v
         JOIN customers c ON c.id = v.customer_id
         WHERE ${whereSql}`,
        params
      );

      const items = db.all<VehicleRow>(
        `SELECT v.*, c.name AS customer_name, c.phone AS customer_phone,
                (SELECT COUNT(*) FROM job_cards j WHERE j.vehicle_id = v.id AND j.status != 'cancelled') AS jobs_count
         FROM vehicles v
         JOIN customers c ON c.id = v.customer_id
         WHERE ${whereSql}
         ORDER BY v.updated_at DESC, v.id DESC
         LIMIT ? OFFSET ?`,
        [...params, pageSize, offset]
      );

      return { items, total: countRow?.total ?? 0, page, pageSize };
    },

    getById(workshopId: number, vehicleId: number): VehicleRow {
      const row = db.get<VehicleRow>(
        `SELECT v.*, c.name AS customer_name, c.phone AS customer_phone,
                (SELECT COUNT(*) FROM job_cards j WHERE j.vehicle_id = v.id AND j.status != 'cancelled') AS jobs_count
         FROM vehicles v
         JOIN customers c ON c.id = v.customer_id
         WHERE v.id = ? AND v.workshop_id = ?`,
        [vehicleId, workshopId]
      );
      if (!row) {
        throw new AppError(404, 'VEHICLE_NOT_FOUND', 'Vehicle not found.');
      }
      return row;
    },

    getServiceHistory(workshopId: number, vehicleId: number) {
      const vehicle = this.getById(workshopId, vehicleId);
      const jobCards = db.all(
        `SELECT j.*, u.name AS mechanic_name,
                COALESCE((SELECT SUM(l.amount_paisa) FROM job_card_labour l WHERE l.job_card_id = j.id), 0) AS labour_total_paisa,
                COALESCE((SELECT SUM(p.line_total_paisa) FROM job_card_parts p WHERE p.job_card_id = j.id), 0) AS parts_total_paisa,
                (SELECT i.invoice_number FROM invoices i WHERE i.job_card_id = j.id AND i.status != 'void' LIMIT 1) AS invoice_number,
                (SELECT i.status FROM invoices i WHERE i.job_card_id = j.id AND i.status != 'void' LIMIT 1) AS invoice_status
         FROM job_cards j
         LEFT JOIN users u ON u.id = j.assigned_mechanic_id
         WHERE j.vehicle_id = ? AND j.workshop_id = ?
         ORDER BY j.created_at DESC`,
        [vehicleId, workshopId]
      );
      return { vehicle, jobCards };
    },

    create(
      workshopId: number,
      input: {
        customer_id: number;
        registration_number: string;
        make: string;
        model: string;
        year?: number | null;
        vehicle_type: VehicleType;
        engine_details?: string | null;
        current_mileage?: number;
        color?: string | null;
        notes?: string | null;
      }
    ): VehicleRow {
      const customer = db.get<{ id: number }>(
        'SELECT id FROM customers WHERE id = ? AND workshop_id = ?',
        [input.customer_id, workshopId]
      );
      if (!customer) {
        throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Assigned customer not found.');
      }
      const reg = input.registration_number.trim().toUpperCase();
      const dup = db.get<{ id: number }>(
        'SELECT id FROM vehicles WHERE workshop_id = ? AND upper(registration_number) = ?',
        [workshopId, reg]
      );
      if (dup) {
        throw new AppError(
          409,
          'DUPLICATE_REGISTRATION',
          `Vehicle with registration ${reg} already exists.`
        );
      }

      const res = db.run(
        `INSERT INTO vehicles (
          workshop_id, customer_id, registration_number, make, model, year,
          vehicle_type, engine_details, current_mileage, color, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          workshopId,
          input.customer_id,
          reg,
          input.make.trim(),
          input.model.trim(),
          input.year ?? null,
          input.vehicle_type,
          input.engine_details?.trim() || null,
          Math.max(0, Math.round(input.current_mileage ?? 0)),
          input.color?.trim() || null,
          input.notes?.trim() || null,
        ]
      );
      return this.getById(workshopId, Number(res.lastInsertRowid));
    },

    update(
      workshopId: number,
      vehicleId: number,
      input: Partial<{
        customer_id: number;
        registration_number: string;
        make: string;
        model: string;
        year: number | null;
        vehicle_type: VehicleType;
        engine_details: string | null;
        current_mileage: number;
        color: string | null;
        notes: string | null;
      }>
    ): VehicleRow {
      const existing = this.getById(workshopId, vehicleId);
      if (input.customer_id !== undefined && input.customer_id !== existing.customer_id) {
        const customer = db.get<{ id: number }>(
          'SELECT id FROM customers WHERE id = ? AND workshop_id = ?',
          [input.customer_id, workshopId]
        );
        if (!customer) {
          throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Assigned customer not found.');
        }
      }
      const nextReg = input.registration_number
        ? input.registration_number.trim().toUpperCase()
        : existing.registration_number;

      if (nextReg !== existing.registration_number) {
        const dup = db.get<{ id: number }>(
          'SELECT id FROM vehicles WHERE workshop_id = ? AND upper(registration_number) = ? AND id != ?',
          [workshopId, nextReg, vehicleId]
        );
        if (dup) {
          throw new AppError(409, 'DUPLICATE_REGISTRATION', `Registration ${nextReg} already exists.`);
        }
      }

      db.run(
        `UPDATE vehicles
         SET customer_id = ?, registration_number = ?, make = ?, model = ?, year = ?,
             vehicle_type = ?, engine_details = ?, current_mileage = ?, color = ?, notes = ?,
             updated_at = datetime('now')
         WHERE id = ? AND workshop_id = ?`,
        [
          input.customer_id ?? existing.customer_id,
          nextReg,
          input.make?.trim() ?? existing.make,
          input.model?.trim() ?? existing.model,
          input.year === undefined ? existing.year : input.year,
          input.vehicle_type ?? existing.vehicle_type,
          input.engine_details === undefined ? existing.engine_details : input.engine_details,
          input.current_mileage === undefined
            ? existing.current_mileage
            : Math.max(0, Math.round(input.current_mileage)),
          input.color === undefined ? existing.color : input.color,
          input.notes === undefined ? existing.notes : input.notes,
          vehicleId,
          workshopId,
        ]
      );
      return this.getById(workshopId, vehicleId);
    },

    remove(workshopId: number, vehicleId: number): void {
      this.getById(workshopId, vehicleId);
      const jobs = db.get<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM job_cards WHERE vehicle_id = ?',
        [vehicleId]
      );
      if ((jobs?.cnt ?? 0) > 0) {
        throw new AppError(
          409,
          'VEHICLE_HAS_HISTORY',
          'Cannot delete a vehicle that has repair job history.'
        );
      }
      db.run('DELETE FROM vehicles WHERE id = ? AND workshop_id = ?', [vehicleId, workshopId]);
    },
  };
}
