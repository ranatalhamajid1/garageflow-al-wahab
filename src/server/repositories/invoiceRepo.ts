import { calculateTotals, formatPkr } from '../../shared/money.js';
import { addDaysToDateString, karachiDateString } from '../../shared/time.js';
import type { InvoiceStatus } from '../../shared/types.js';
import type { DatabaseDriver, SqlParam } from '../db/driver.js';
import { AppError } from '../errors.js';

export interface InvoiceRow {
  id: number;
  workshop_id: number;
  invoice_number: string;
  job_card_id: number;
  customer_id: number;
  estimate_id: number | null;
  status: InvoiceStatus;
  issue_date: string;
  due_date: string;
  labour_total_paisa: number;
  parts_total_paisa: number;
  subtotal_paisa: number;
  discount_paisa: number;
  tax_rate_bps: number;
  tax_paisa: number;
  grand_total_paisa: number;
  paid_paisa: number;
  balance_paisa: number;
  notes: string | null;
  created_by_user_id: number | null;
  created_at: string;
  updated_at: string;
  job_number?: string;
  customer_name?: string;
  customer_phone?: string;
  registration_number?: string;
  make?: string;
  model?: string;
}

export interface PaymentRow {
  id: number;
  workshop_id: number;
  receipt_number: string;
  invoice_id: number;
  customer_id: number;
  amount_paisa: number;
  payment_method_code: string;
  payment_method_name: string;
  reference_no: string | null;
  notes: string | null;
  paid_at: string;
  recorded_by_user_id: number | null;
  created_at: string;
  recorded_by_name?: string | null;
}

function nextCode(
  db: DatabaseDriver,
  table: 'invoices' | 'payments',
  prefix: string,
  workshopId?: number,
  configuredNext = 1
): string {
  const year = new Date().getUTCFullYear();
  const row = db.get<{ max_id: number | null }>(`SELECT MAX(id) AS max_id FROM ${table}`);
  const next = Math.max(configuredNext, (row?.max_id ?? 0) + 1);
  if (table === 'invoices' && workshopId) {
    db.run('UPDATE workshops SET invoice_next_number = ? WHERE id = ?', [next + 1, workshopId]);
  }
  return `${prefix}-${year}-${String(next).padStart(4, '0')}`;
}

export function createInvoiceRepo(db: DatabaseDriver) {
  return {
    list(
      workshopId: number,
      opts?: {
        status?: InvoiceStatus;
        customerId?: number;
        search?: string;
        page?: number;
        pageSize?: number;
      }
    ): { items: InvoiceRow[]; total: number; page: number; pageSize: number } {
      const page = Math.max(1, opts?.page ?? 1);
      const pageSize = Math.min(100, Math.max(1, opts?.pageSize ?? 25));
      const offset = (page - 1) * pageSize;

      const conditions: string[] = ['i.workshop_id = ?'];
      const params: SqlParam[] = [workshopId];

      if (opts?.status) {
        conditions.push('i.status = ?');
        params.push(opts.status);
      }
      if (opts?.customerId) {
        conditions.push('i.customer_id = ?');
        params.push(opts.customerId);
      }
      if (opts?.search?.trim()) {
        const q = `%${opts.search.trim()}%`;
        conditions.push(
          '(i.invoice_number LIKE ? OR j.job_number LIKE ? OR c.name LIKE ? OR c.phone LIKE ? OR v.registration_number LIKE ?)'
        );
        params.push(q, q, q, q, q);
      }

      const whereSql = conditions.join(' AND ');
      const countRow = db.get<{ total: number }>(
        `SELECT COUNT(*) AS total
         FROM invoices i
         JOIN job_cards j ON j.id = i.job_card_id
         JOIN customers c ON c.id = i.customer_id
         JOIN vehicles v ON v.id = j.vehicle_id
         WHERE ${whereSql}`,
        params
      );

      const items = db.all<InvoiceRow>(
        `SELECT i.*, j.job_number, c.name AS customer_name, c.phone AS customer_phone,
                v.registration_number, v.make, v.model
         FROM invoices i
         JOIN job_cards j ON j.id = i.job_card_id
         JOIN customers c ON c.id = i.customer_id
         JOIN vehicles v ON v.id = j.vehicle_id
         WHERE ${whereSql}
         ORDER BY i.created_at DESC, i.id DESC
         LIMIT ? OFFSET ?`,
        [...params, pageSize, offset]
      );

      return { items, total: countRow?.total ?? 0, page, pageSize };
    },

    getById(workshopId: number, invoiceId: number) {
      const invoice = db.get<InvoiceRow>(
        `SELECT i.*, j.job_number, c.name AS customer_name, c.phone AS customer_phone,
                v.registration_number, v.make, v.model
         FROM invoices i
         JOIN job_cards j ON j.id = i.job_card_id
         JOIN customers c ON c.id = i.customer_id
         JOIN vehicles v ON v.id = j.vehicle_id
         WHERE i.id = ? AND i.workshop_id = ?`,
        [invoiceId, workshopId]
      );
      if (!invoice) {
        throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
      }
      const workshop = db.get('SELECT * FROM workshops WHERE id = ?', [workshopId]);
      const customer = db.get('SELECT * FROM customers WHERE id = ?', [invoice.customer_id]);
      const job = db.get('SELECT * FROM job_cards WHERE id = ?', [invoice.job_card_id]);
      const labour = db.all('SELECT * FROM job_card_labour WHERE job_card_id = ? ORDER BY id ASC', [
        invoice.job_card_id,
      ]);
      const parts = db.all('SELECT * FROM job_card_parts WHERE job_card_id = ? ORDER BY id ASC', [
        invoice.job_card_id,
      ]);
      const payments = db.all<PaymentRow>(
        `SELECT p.*, u.name AS recorded_by_name
         FROM payments p
         LEFT JOIN users u ON u.id = p.recorded_by_user_id
         WHERE p.invoice_id = ?
         ORDER BY p.paid_at DESC, p.id DESC`,
        [invoiceId]
      );

      return { invoice, workshop, customer, job, labour, parts, payments };
    },

    createFromJobCard(
      workshopId: number,
      jobCardId: number,
      input: {
        discount_paisa?: number;
        tax_rate_bps?: number;
        due_date?: string;
        notes?: string | null;
      },
      actor: { name: string; userId: number }
    ) {
      return db.transaction(() => {
        const workshop = db.get<{
          invoice_prefix: string;
          invoice_next_number: number;
          tax_rate_bps: number;
          invoice_due_days: number;
        }>(
          'SELECT invoice_prefix, invoice_next_number, tax_rate_bps, invoice_due_days FROM workshops WHERE id = ?',
          [workshopId]
        );

        const job = db.get<{ id: number; job_number: string; customer_id: number; status: string }>(
          'SELECT id, job_number, customer_id, status FROM job_cards WHERE id = ? AND workshop_id = ?',
          [jobCardId, workshopId]
        );
        if (!job) {
          throw new AppError(404, 'JOB_CARD_NOT_FOUND', 'Job card not found.');
        }
        if (job.status === 'cancelled') {
          throw new AppError(409, 'JOB_CANCELLED', 'Cannot invoice a cancelled job card.');
        }

        const existing = db.get<{ id: number; invoice_number: string }>(
          `SELECT id, invoice_number FROM invoices WHERE job_card_id = ? AND status != 'void' LIMIT 1`,
          [jobCardId]
        );
        if (existing) {
          throw new AppError(
            409,
            'INVOICE_ALREADY_EXISTS',
            `Invoice ${existing.invoice_number} already exists for ${job.job_number}.`
          );
        }

        const labourSum = db.get<{ total: number }>(
          'SELECT COALESCE(SUM(amount_paisa), 0) AS total FROM job_card_labour WHERE job_card_id = ?',
          [jobCardId]
        );
        const partsSum = db.get<{ total: number }>(
          'SELECT COALESCE(SUM(line_total_paisa), 0) AS total FROM job_card_parts WHERE job_card_id = ?',
          [jobCardId]
        );

        const labourPaisa = labourSum?.total ?? 0;
        const partsPaisa = partsSum?.total ?? 0;
        if (labourPaisa === 0 && partsPaisa === 0) {
          throw new AppError(
            400,
            'EMPTY_INVOICE',
            'Add labour charges or spare parts before generating an invoice.'
          );
        }

        const approvedEstimate = db.get<{
          id: number;
          discount_paisa: number;
          tax_rate_bps: number;
        }>(
          `SELECT id, discount_paisa, tax_rate_bps FROM estimates
           WHERE job_card_id = ? AND status = 'approved'
           ORDER BY id DESC LIMIT 1`,
          [jobCardId]
        );

        const totals = calculateTotals({
          labourPaisa,
          partsPaisa,
          discountPaisa: input.discount_paisa ?? approvedEstimate?.discount_paisa ?? 0,
          taxRateBps:
            input.tax_rate_bps ?? approvedEstimate?.tax_rate_bps ?? workshop?.tax_rate_bps ?? 1600,
        });

        const issueDate = karachiDateString();
        const dueDate =
          input.due_date || addDaysToDateString(issueDate, workshop?.invoice_due_days ?? 7);
        const invoiceNumber = nextCode(
          db,
          'invoices',
          workshop?.invoice_prefix ?? 'INV',
          workshopId,
          workshop?.invoice_next_number ?? 1
        );

        const res = db.run(
          `INSERT INTO invoices (
            workshop_id, invoice_number, job_card_id, customer_id, estimate_id, status,
            issue_date, due_date, labour_total_paisa, parts_total_paisa, subtotal_paisa,
            discount_paisa, tax_rate_bps, tax_paisa, grand_total_paisa, paid_paisa,
            balance_paisa, notes, created_by_user_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
          [
            workshopId,
            invoiceNumber,
            jobCardId,
            job.customer_id,
            approvedEstimate?.id ?? null,
            totals.grandTotalPaisa === 0 ? 'paid' : 'unpaid',
            issueDate,
            dueDate,
            totals.labourPaisa,
            totals.partsPaisa,
            totals.subtotalPaisa,
            totals.discountPaisa,
            totals.taxRateBps,
            totals.taxPaisa,
            totals.grandTotalPaisa,
            totals.grandTotalPaisa,
            input.notes?.trim() || null,
            actor.userId,
          ]
        );
        const invoiceId = Number(res.lastInsertRowid);

        db.run(
          `INSERT INTO job_card_events (
            job_card_id, event_type, description, actor_type, actor_name, actor_user_id
          ) VALUES (?, 'invoice_created', ?, 'user', ?, ?)`,
          [
            jobCardId,
            `Invoice ${invoiceNumber} issued for ${formatPkr(totals.grandTotalPaisa)} (due ${dueDate}).`,
            actor.name,
            actor.userId,
          ]
        );

        return this.getById(workshopId, invoiceId);
      });
    },

    recordPayment(
      workshopId: number,
      invoiceId: number,
      input: {
        amount_paisa: number;
        payment_method_code: string;
        reference_no?: string | null;
        notes?: string | null;
        paid_at?: string;
      },
      actor: { name: string; userId: number }
    ) {
      const amount = Math.round(input.amount_paisa);
      if (amount <= 0) {
        throw new AppError(400, 'INVALID_PAYMENT_AMOUNT', 'Payment amount must be greater than zero.');
      }

      return db.transaction(() => {
        const detail = this.getById(workshopId, invoiceId);
        const inv = detail.invoice;

        if (inv.status === 'void') {
          throw new AppError(409, 'INVOICE_VOID', 'Cannot record payment against a void invoice.');
        }
        if (inv.balance_paisa <= 0) {
          throw new AppError(409, 'INVOICE_ALREADY_PAID', 'Invoice is already fully paid.');
        }
        if (amount > inv.balance_paisa) {
          throw new AppError(
            400,
            'PAYMENT_EXCEEDS_BALANCE',
            `Payment (${formatPkr(amount)}) exceeds remaining balance (${formatPkr(inv.balance_paisa)}).`
          );
        }

        const method = db.get<{ code: string; name: string; is_active: number }>(
          'SELECT code, name, is_active FROM payment_methods WHERE workshop_id = ? AND code = ?',
          [workshopId, input.payment_method_code.trim().toLowerCase()]
        );
        if (!method || method.is_active !== 1) {
          throw new AppError(400, 'INVALID_PAYMENT_METHOD', 'Selected payment method is invalid or inactive.');
        }

        const receiptNumber = nextCode(db, 'payments', 'RCP');
        const paidAt = input.paid_at ? new Date(input.paid_at).toISOString() : new Date().toISOString();

        const pRes = db.run(
          `INSERT INTO payments (
            workshop_id, receipt_number, invoice_id, customer_id, amount_paisa,
            payment_method_code, payment_method_name, reference_no, notes, paid_at, recorded_by_user_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            workshopId,
            receiptNumber,
            invoiceId,
            inv.customer_id,
            amount,
            method.code,
            method.name,
            input.reference_no?.trim() || null,
            input.notes?.trim() || null,
            paidAt,
            actor.userId,
          ]
        );

        const nextPaid = inv.paid_paisa + amount;
        const nextBalance = inv.grand_total_paisa - nextPaid;
        const nextStatus: InvoiceStatus =
          nextBalance === 0
            ? 'paid'
            : inv.due_date < karachiDateString()
              ? 'overdue'
              : 'partial';

        db.run(
          `UPDATE invoices
           SET paid_paisa = ?, balance_paisa = ?, status = ?, updated_at = datetime('now')
           WHERE id = ?`,
          [nextPaid, nextBalance, nextStatus, invoiceId]
        );

        db.run(
          `INSERT INTO job_card_events (
            job_card_id, event_type, description, actor_type, actor_name, actor_user_id
          ) VALUES (?, 'payment_recorded', ?, 'user', ?, ?)`,
          [
            inv.job_card_id,
            `Payment ${receiptNumber} (${formatPkr(amount)} via ${method.name}) recorded. Remaining balance: ${formatPkr(nextBalance)}.`,
            actor.name,
            actor.userId,
          ]
        );

        const payment = db.get<PaymentRow>('SELECT * FROM payments WHERE id = ?', [
          Number(pRes.lastInsertRowid),
        ])!;
        return {
          payment,
          invoiceDetail: this.getById(workshopId, invoiceId),
        };
      });
    },
  };
}
