import type { DatabaseDriver, SqlParam } from '../db/driver.js';
import { AppError } from '../errors.js';

export interface CustomerListRow {
  id: number;
  workshop_id: number;
  name: string;
  phone: string;
  email: string | null;
  address: string | null;
  notes: string | null;
  whatsapp_opt_in: number;
  is_archived: number;
  created_at: string;
  updated_at: string;
  vehicles_count: number;
  jobs_count: number;
  outstanding_balance_paisa: number;
}

export function createCustomerRepo(db: DatabaseDriver) {
  return {
    list(
      workshopId: number,
      opts?: {
        search?: string;
        archived?: 'active' | 'archived' | 'all';
        hasOutstanding?: boolean;
        page?: number;
        pageSize?: number;
      }
    ): { items: CustomerListRow[]; total: number; page: number; pageSize: number } {
      const page = Math.max(1, opts?.page ?? 1);
      const pageSize = Math.min(100, Math.max(1, opts?.pageSize ?? 20));
      const offset = (page - 1) * pageSize;
      const conditions: string[] = ['c.workshop_id = ?'];
      const params: SqlParam[] = [workshopId];

      if (opts?.archived === 'archived') {
        conditions.push('c.is_archived = 1');
      } else if (opts?.archived !== 'all') {
        conditions.push('c.is_archived = 0');
      }

      if (opts?.search?.trim()) {
        const q = `%${opts.search.trim()}%`;
        conditions.push('(c.name LIKE ? OR c.phone LIKE ? OR COALESCE(c.email, \'\') LIKE ?)');
        params.push(q, q, q);
      }

      const whereSql = conditions.join(' AND ');
      const havingSql = opts?.hasOutstanding ? 'HAVING outstanding_balance_paisa > 0' : '';

      const baseQuery = `
        SELECT c.*,
          (SELECT COUNT(*) FROM vehicles v WHERE v.customer_id = c.id) AS vehicles_count,
          (SELECT COUNT(*) FROM job_cards j WHERE j.customer_id = c.id AND j.status != 'cancelled') AS jobs_count,
          COALESCE(
            (SELECT SUM(i.balance_paisa) FROM invoices i WHERE i.customer_id = c.id AND i.status != 'void'),
            0
          ) AS outstanding_balance_paisa
        FROM customers c
        WHERE ${whereSql}
        GROUP BY c.id
        ${havingSql}
      `;

      const countRow = db.get<{ total: number }>(
        `SELECT COUNT(*) AS total FROM (${baseQuery})`,
        params
      );
      const items = db.all<CustomerListRow>(
        `${baseQuery} ORDER BY c.updated_at DESC, c.id DESC LIMIT ? OFFSET ?`,
        [...params, pageSize, offset]
      );

      return {
        items,
        total: countRow?.total ?? 0,
        page,
        pageSize,
      };
    },

    getById(workshopId: number, customerId: number): CustomerListRow {
      const row = db.get<CustomerListRow>(
        `SELECT c.*,
          (SELECT COUNT(*) FROM vehicles v WHERE v.customer_id = c.id) AS vehicles_count,
          (SELECT COUNT(*) FROM job_cards j WHERE j.customer_id = c.id AND j.status != 'cancelled') AS jobs_count,
          COALESCE(
            (SELECT SUM(i.balance_paisa) FROM invoices i WHERE i.customer_id = c.id AND i.status != 'void'),
            0
          ) AS outstanding_balance_paisa
         FROM customers c
         WHERE c.id = ? AND c.workshop_id = ?`,
        [customerId, workshopId]
      );
      if (!row) {
        throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found.');
      }
      return row;
    },

    getDetail(workshopId: number, customerId: number) {
      const customer = this.getById(workshopId, customerId);
      const vehicles = db.all(
        'SELECT * FROM vehicles WHERE customer_id = ? AND workshop_id = ? ORDER BY created_at DESC',
        [customerId, workshopId]
      );
      const jobCards = db.all(
        `SELECT j.*, v.registration_number, v.make, v.model, v.vehicle_type,
                u.name AS mechanic_name
         FROM job_cards j
         JOIN vehicles v ON v.id = j.vehicle_id
         LEFT JOIN users u ON u.id = j.assigned_mechanic_id
         WHERE j.customer_id = ? AND j.workshop_id = ?
         ORDER BY j.created_at DESC`,
        [customerId, workshopId]
      );
      const invoices = db.all(
        `SELECT i.*, j.job_number
         FROM invoices i
         JOIN job_cards j ON j.id = i.job_card_id
         WHERE i.customer_id = ? AND i.workshop_id = ?
         ORDER BY i.created_at DESC`,
        [customerId, workshopId]
      );
      const payments = db.all(
        `SELECT p.*, i.invoice_number
         FROM payments p
         JOIN invoices i ON i.id = p.invoice_id
         WHERE p.customer_id = ? AND p.workshop_id = ?
         ORDER BY p.paid_at DESC`,
        [customerId, workshopId]
      );

      return { customer, vehicles, jobCards, invoices, payments };
    },

    create(
      workshopId: number,
      input: {
        name: string;
        phone: string;
        email?: string | null;
        address?: string | null;
        notes?: string | null;
        whatsapp_opt_in?: boolean;
      }
    ): CustomerListRow {
      const res = db.run(
        `INSERT INTO customers (workshop_id, name, phone, email, address, notes, whatsapp_opt_in)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          workshopId,
          input.name.trim(),
          input.phone.trim(),
          input.email?.trim() || null,
          input.address?.trim() || null,
          input.notes?.trim() || null,
          input.whatsapp_opt_in === false ? 0 : 1,
        ]
      );
      return this.getById(workshopId, Number(res.lastInsertRowid));
    },

    update(
      workshopId: number,
      customerId: number,
      input: Partial<{
        name: string;
        phone: string;
        email: string | null;
        address: string | null;
        notes: string | null;
        whatsapp_opt_in: boolean;
      }>
    ): CustomerListRow {
      const existing = this.getById(workshopId, customerId);
      db.run(
        `UPDATE customers
         SET name = ?, phone = ?, email = ?, address = ?, notes = ?, whatsapp_opt_in = ?, updated_at = datetime('now')
         WHERE id = ? AND workshop_id = ?`,
        [
          input.name?.trim() ?? existing.name,
          input.phone?.trim() ?? existing.phone,
          input.email === undefined ? existing.email : input.email?.trim() || null,
          input.address === undefined ? existing.address : input.address?.trim() || null,
          input.notes === undefined ? existing.notes : input.notes?.trim() || null,
          input.whatsapp_opt_in === undefined
            ? existing.whatsapp_opt_in
            : input.whatsapp_opt_in
              ? 1
              : 0,
          customerId,
          workshopId,
        ]
      );
      return this.getById(workshopId, customerId);
    },

    archive(workshopId: number, customerId: number, isArchived: boolean): CustomerListRow {
      const existing = this.getById(workshopId, customerId);
      if (isArchived) {
        const activeJobs = db.get<{ cnt: number }>(
          `SELECT COUNT(*) AS cnt FROM job_cards
           WHERE customer_id = ? AND status NOT IN ('delivered', 'cancelled')`,
          [customerId]
        );
        if ((activeJobs?.cnt ?? 0) > 0) {
          throw new AppError(
            409,
            'CUSTOMER_HAS_ACTIVE_JOBS',
            'Cannot archive a customer with active repair job cards.'
          );
        }
        if (existing.outstanding_balance_paisa > 0) {
          throw new AppError(
            409,
            'CUSTOMER_HAS_BALANCE',
            'Cannot archive a customer with an unpaid invoice balance.'
          );
        }
      }
      db.run(
        `UPDATE customers SET is_archived = ?, updated_at = datetime('now')
         WHERE id = ? AND workshop_id = ?`,
        [isArchived ? 1 : 0, customerId, workshopId]
      );
      return this.getById(workshopId, customerId);
    },

    remove(workshopId: number, customerId: number): void {
      this.getById(workshopId, customerId);
      const jobCount = db.get<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM job_cards WHERE customer_id = ?',
        [customerId]
      );
      const invoiceCount = db.get<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM invoices WHERE customer_id = ?',
        [customerId]
      );
      const vehicleCount = db.get<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM vehicles WHERE customer_id = ?',
        [customerId]
      );
      if (
        (jobCount?.cnt ?? 0) > 0 ||
        (invoiceCount?.cnt ?? 0) > 0 ||
        (vehicleCount?.cnt ?? 0) > 0
      ) {
        throw new AppError(
          409,
          'CUSTOMER_DELETE_RESTRICTED',
          'Cannot delete a customer with registered vehicles, job cards, or invoices. Archive the customer instead.'
        );
      }
      db.run('DELETE FROM customers WHERE id = ? AND workshop_id = ?', [customerId, workshopId]);
    },
  };
}
