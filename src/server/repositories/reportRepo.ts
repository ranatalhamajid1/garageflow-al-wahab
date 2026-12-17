import {
  addDaysToDateString,
  karachiDateString,
  karachiDayBoundsUtc,
} from '../../shared/time.js';
import type { DatabaseDriver } from '../db/driver.js';

function csvEscape(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  // Neutralize spreadsheet formula injection (=, +, -, @, tab, carriage return)
  const str = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers.map(csvEscape).join(',')];
  for (const row of rows) {
    lines.push(row.map(csvEscape).join(','));
  }
  return lines.join('\r\n');
}

export function createReportRepo(db: DatabaseDriver) {
  return {
    getDashboardOverview(workshopId: number, now: Date = new Date()) {
      const todayBounds = karachiDayBoundsUtc(karachiDateString(now));

      const todayAppointmentsList = db.all(
        `SELECT a.*, u.name AS mechanic_name
         FROM appointments a
         LEFT JOIN users u ON u.id = a.assigned_mechanic_id
         WHERE a.workshop_id = ?
           AND a.scheduled_start >= ?
           AND a.scheduled_start <= ?
           AND a.status NOT IN ('cancelled', 'no_show')
         ORDER BY a.scheduled_start ASC`,
        [workshopId, todayBounds.startIso, todayBounds.endIso]
      );

      const activeJobsRow = db.get<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM job_cards
         WHERE workshop_id = ? AND status NOT IN ('delivered', 'cancelled')`,
        [workshopId]
      );

      const awaitingPartsList = db.all(
        `SELECT j.id, j.job_number, j.updated_at,
                c.name AS customer_name, c.phone AS customer_phone,
                v.registration_number, v.make, v.model
         FROM job_cards j
         JOIN customers c ON c.id = j.customer_id
         JOIN vehicles v ON v.id = j.vehicle_id
         WHERE j.workshop_id = ? AND j.status = 'parts_pending'
         ORDER BY j.updated_at ASC`,
        [workshopId]
      );

      const todaysCollectedRow = db.get<{ total: number }>(
        `SELECT COALESCE(SUM(amount_paisa), 0) AS total
         FROM payments
         WHERE workshop_id = ? AND paid_at >= ? AND paid_at <= ?`,
        [workshopId, todayBounds.startIso, todayBounds.endIso]
      );

      const monthPrefix = todayBounds.dateStr.slice(0, 7);
      const monthStartBounds = karachiDayBoundsUtc(`${monthPrefix}-01`);
      const monthlyCollectedRow = db.get<{ total: number }>(
        `SELECT COALESCE(SUM(amount_paisa), 0) AS total
         FROM payments
         WHERE workshop_id = ? AND paid_at >= ? AND paid_at <= ?`,
        [workshopId, monthStartBounds.startIso, todayBounds.endIso]
      );

      const readyForCollectionList = db.all(
        `SELECT j.id, j.job_number, j.ready_for_collection_since,
                c.name AS customer_name, c.phone AS customer_phone,
                v.registration_number, v.make, v.model
         FROM job_cards j
         JOIN customers c ON c.id = j.customer_id
         JOIN vehicles v ON v.id = j.vehicle_id
         WHERE j.workshop_id = ? AND j.status = 'ready_for_collection'
         ORDER BY j.ready_for_collection_since ASC`,
        [workshopId]
      );

      const pendingApprovalsList = db.all(
        `SELECT j.id, j.job_number, j.awaiting_approval_since,
                c.name AS customer_name, c.phone AS customer_phone,
                v.registration_number, v.make, v.model,
                e.estimate_number, e.approval_token, e.grand_total_paisa
         FROM job_cards j
         JOIN customers c ON c.id = j.customer_id
         JOIN vehicles v ON v.id = j.vehicle_id
         LEFT JOIN estimates e ON e.job_card_id = j.id AND e.status = 'sent'
         WHERE j.workshop_id = ? AND j.status = 'awaiting_approval'
         ORDER BY j.awaiting_approval_since ASC`,
        [workshopId]
      );

      const collectedRow = db.get<{ total: number }>(
        `SELECT COALESCE(SUM(amount_paisa), 0) AS total
         FROM payments WHERE workshop_id = ?`,
        [workshopId]
      );

      const outstandingRow = db.get<{ total: number; count: number }>(
        `SELECT COALESCE(SUM(balance_paisa), 0) AS total, COUNT(*) AS count
         FROM invoices
         WHERE workshop_id = ? AND status != 'void' AND balance_paisa > 0`,
        [workshopId]
      );

      const lowStockParts = db.all(
        `SELECT id, sku, name, category, unit, quantity_on_hand, reorder_level, supplier_name
         FROM inventory_items
         WHERE workshop_id = ? AND is_active = 1 AND quantity_on_hand <= reorder_level
         ORDER BY quantity_on_hand ASC, name ASC`,
        [workshopId]
      );

      const recentTransactions = db.all(
        `SELECT p.id, p.receipt_number, p.amount_paisa, p.payment_method_name, p.paid_at,
                i.invoice_number, c.name AS customer_name
         FROM payments p
         JOIN invoices i ON i.id = p.invoice_id
         JOIN customers c ON c.id = p.customer_id
         WHERE p.workshop_id = ?
         ORDER BY p.paid_at DESC, p.id DESC
         LIMIT 8`,
        [workshopId]
      );

      const activityTimeline = db.all(
        `SELECT e.id, e.job_card_id, e.event_type, e.description, e.actor_type, e.actor_name,
                e.created_at, j.job_number, v.registration_number
         FROM job_card_events e
         JOIN job_cards j ON j.id = e.job_card_id
         JOIN vehicles v ON v.id = j.vehicle_id
         WHERE j.workshop_id = ?
         ORDER BY e.created_at DESC, e.id DESC
         LIMIT 12`,
        [workshopId]
      );

      const statusBreakdown = db.all<{ status: string; count: number }>(
        `SELECT status, COUNT(*) AS count
         FROM job_cards
         WHERE workshop_id = ? AND status != 'cancelled'
         GROUP BY status`,
        [workshopId]
      );

      return {
        todayDate: todayBounds.dateStr,
        kpis: {
          todaysAppointments: todayAppointmentsList.length,
          activeRepairJobs: activeJobsRow?.cnt ?? 0,
          awaitingParts: awaitingPartsList.length,
          readyForCollection: readyForCollectionList.length,
          pendingCustomerApprovals: pendingApprovalsList.length,
          todaysCollectedPaisa: todaysCollectedRow?.total ?? 0,
          monthlyCollectedPaisa: monthlyCollectedRow?.total ?? 0,
          totalCollectedPaisa: collectedRow?.total ?? 0,
          outstandingPaymentsPaisa: outstandingRow?.total ?? 0,
          outstandingInvoicesCount: outstandingRow?.count ?? 0,
          lowStockPartsCount: lowStockParts.length,
        },
        todayAppointments: todayAppointmentsList,
        awaitingParts: awaitingPartsList,
        readyForCollection: readyForCollectionList,
        pendingApprovals: pendingApprovalsList,
        lowStockParts,
        recentTransactions,
        activityTimeline,
        statusBreakdown,
      };
    },

    getOperationalReport(workshopId: number, fromDate?: string, toDate?: string) {
      const today = karachiDateString();
      const from = fromDate || addDaysToDateString(today, -30);
      const to = toDate || today;

      const fromBounds = karachiDayBoundsUtc(from);
      const toBounds = karachiDayBoundsUtc(to);

      // Daily revenue series (payments collected by Karachi calendar day)
      const dailyRevenue = db.all<{ day: string; collected_paisa: number; payment_count: number }>(
        `SELECT substr(datetime(paid_at, '+5 hours'), 1, 10) AS day,
                COALESCE(SUM(amount_paisa), 0) AS collected_paisa,
                COUNT(*) AS payment_count
         FROM payments
         WHERE workshop_id = ? AND paid_at >= ? AND paid_at <= ?
         GROUP BY day
         ORDER BY day ASC`,
        [workshopId, fromBounds.startIso, toBounds.endIso]
      );

      // Weekly revenue series (ISO week in Karachi time)
      const weeklyRevenue = db.all<{ week: string; collected_paisa: number; payment_count: number }>(
        `SELECT strftime('%Y-W%W', datetime(paid_at, '+5 hours')) AS week,
                COALESCE(SUM(amount_paisa), 0) AS collected_paisa,
                COUNT(*) AS payment_count
         FROM payments
         WHERE workshop_id = ? AND paid_at >= ? AND paid_at <= ?
         GROUP BY week
         ORDER BY week ASC`,
        [workshopId, fromBounds.startIso, toBounds.endIso]
      );

      // Monthly revenue series
      const monthlyRevenue = db.all<{ month: string; collected_paisa: number; payment_count: number }>(
        `SELECT substr(datetime(paid_at, '+5 hours'), 1, 7) AS month,
                COALESCE(SUM(amount_paisa), 0) AS collected_paisa,
                COUNT(*) AS payment_count
         FROM payments
         WHERE workshop_id = ? AND paid_at >= ? AND paid_at <= ?
         GROUP BY month
         ORDER BY month ASC`,
        [workshopId, fromBounds.startIso, toBounds.endIso]
      );

      const collectedTotalRow = db.get<{ total: number }>(
        `SELECT COALESCE(SUM(amount_paisa), 0) AS total
         FROM payments
         WHERE workshop_id = ? AND paid_at >= ? AND paid_at <= ?`,
        [workshopId, fromBounds.startIso, toBounds.endIso]
      );

      const collectedByMethod = db.all<{
        payment_method_code: string;
        payment_method_name: string;
        collected_paisa: number;
        count: number;
      }>(
        `SELECT payment_method_code, payment_method_name,
                COALESCE(SUM(amount_paisa), 0) AS collected_paisa,
                COUNT(*) AS count
         FROM payments
         WHERE workshop_id = ? AND paid_at >= ? AND paid_at <= ?
         GROUP BY payment_method_code, payment_method_name
         ORDER BY collected_paisa DESC`,
        [workshopId, fromBounds.startIso, toBounds.endIso]
      );

      const outstandingRow = db.get<{ total: number; count: number }>(
        `SELECT COALESCE(SUM(balance_paisa), 0) AS total, COUNT(*) AS count
         FROM invoices
         WHERE workshop_id = ? AND status != 'void' AND balance_paisa > 0`,
        [workshopId]
      );

      const outstandingInvoices = db.all(
        `SELECT i.id, i.invoice_number, i.issue_date, i.due_date, i.status,
                i.grand_total_paisa, i.paid_paisa, i.balance_paisa,
                c.name AS customer_name, c.phone AS customer_phone,
                j.job_number
         FROM invoices i
         JOIN customers c ON c.id = i.customer_id
         JOIN job_cards j ON j.id = i.job_card_id
         WHERE i.workshop_id = ? AND i.status != 'void' AND i.balance_paisa > 0
         ORDER BY i.due_date ASC`,
        [workshopId]
      );

      const invoicedBreakdown = db.get<{
        invoiced_total_paisa: number;
        labour_revenue_paisa: number;
        parts_revenue_paisa: number;
        tax_total_paisa: number;
        discount_total_paisa: number;
      }>(
        `SELECT COALESCE(SUM(grand_total_paisa), 0) AS invoiced_total_paisa,
                COALESCE(SUM(labour_total_paisa), 0) AS labour_revenue_paisa,
                COALESCE(SUM(parts_total_paisa), 0) AS parts_revenue_paisa,
                COALESCE(SUM(tax_paisa), 0) AS tax_total_paisa,
                COALESCE(SUM(discount_paisa), 0) AS discount_total_paisa
         FROM invoices
         WHERE workshop_id = ? AND status != 'void' AND issue_date >= ? AND issue_date <= ?`,
        [workshopId, from, to]
      );

      // Cost of parts consumed on invoiced jobs in period
      const partsCogsRow = db.get<{ total: number }>(
        `SELECT COALESCE(SUM(jcp.unit_cost_paisa * jcp.quantity), 0) AS total
         FROM job_card_parts jcp
         JOIN invoices i ON i.job_card_id = jcp.job_card_id
         WHERE i.workshop_id = ? AND i.status != 'void' AND i.issue_date >= ? AND i.issue_date <= ?`,
        [workshopId, from, to]
      );

      // Actual cash spent on inventory purchase entries in period
      const partsPurchasedRow = db.get<{ total: number }>(
        `SELECT COALESCE(SUM(quantity_delta * unit_cost_paisa), 0) AS total
         FROM stock_movements
         WHERE workshop_id = ? AND movement_type = 'purchase' AND created_at >= ? AND created_at <= ?`,
        [workshopId, fromBounds.startIso, toBounds.endIso]
      );

      const labourRevenue = invoicedBreakdown?.labour_revenue_paisa ?? 0;
      const partsRevenue = invoicedBreakdown?.parts_revenue_paisa ?? 0;
      const discountTotal = invoicedBreakdown?.discount_total_paisa ?? 0;
      const partsCogs = partsCogsRow?.total ?? 0;
      const estimatedGrossProfitPaisa = labourRevenue + partsRevenue - discountTotal - partsCogs;

      const frequentVehicles = db.all(
        `SELECT v.id, v.registration_number, v.make, v.model, v.vehicle_type,
                c.name AS customer_name, COUNT(j.id) AS visits_count,
                MAX(j.created_at) AS last_visit_at
         FROM job_cards j
         JOIN vehicles v ON v.id = j.vehicle_id
         JOIN customers c ON c.id = j.customer_id
         WHERE j.workshop_id = ? AND j.status != 'cancelled'
         GROUP BY v.id
         ORDER BY visits_count DESC, last_visit_at DESC
         LIMIT 10`,
        [workshopId]
      );

      const commonCategories = db.all<{
        repair_category: string;
        job_count: number;
        total_revenue_paisa: number;
      }>(
        `SELECT j.repair_category, COUNT(j.id) AS job_count,
                COALESCE(SUM(i.grand_total_paisa), 0) AS total_revenue_paisa
         FROM job_cards j
         LEFT JOIN invoices i ON i.job_card_id = j.id AND i.status != 'void'
         WHERE j.workshop_id = ? AND j.status != 'cancelled'
         GROUP BY j.repair_category
         ORDER BY job_count DESC`,
        [workshopId]
      );

      const completedJobsRow = db.get<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt
         FROM job_cards
         WHERE workshop_id = ?
           AND status IN ('ready_for_collection', 'delivered')
           AND COALESCE(actual_completion_at, updated_at) >= ?
           AND COALESCE(actual_completion_at, updated_at) <= ?`,
        [workshopId, fromBounds.startIso, toBounds.endIso]
      );

      const repeatCustomers = db.all<{
        id: number;
        name: string;
        phone: string;
        jobs_count: number;
        invoiced_total_paisa: number;
        last_visit_at: string;
      }>(
        `SELECT c.id, c.name, c.phone,
                COUNT(DISTINCT j.id) AS jobs_count,
                COALESCE(SUM(CASE WHEN i.status != 'void' THEN i.grand_total_paisa ELSE 0 END), 0) AS invoiced_total_paisa,
                MAX(j.created_at) AS last_visit_at
         FROM customers c
         JOIN job_cards j ON j.customer_id = c.id AND j.status != 'cancelled'
         LEFT JOIN invoices i ON i.job_card_id = j.id AND i.status != 'void'
         WHERE c.workshop_id = ?
         GROUP BY c.id
         HAVING jobs_count >= 2
         ORDER BY jobs_count DESC, last_visit_at DESC
         LIMIT 15`,
        [workshopId]
      );

      const mechanicWorkload = db.all<{
        id: number;
        name: string;
        active_jobs: number;
        completed_jobs: number;
        labour_billed_paisa: number;
      }>(
        `SELECT u.id, u.name,
                COUNT(DISTINCT CASE WHEN j.status NOT IN ('delivered', 'cancelled') THEN j.id END) AS active_jobs,
                COUNT(DISTINCT CASE WHEN j.status IN ('ready_for_collection', 'delivered') THEN j.id END) AS completed_jobs,
                COALESCE(SUM(l.amount_paisa), 0) AS labour_billed_paisa
         FROM users u
         LEFT JOIN job_cards j ON j.assigned_mechanic_id = u.id AND j.workshop_id = u.workshop_id
         LEFT JOIN job_card_labour l ON l.job_card_id = j.id
         WHERE u.workshop_id = ? AND u.role = 'mechanic' AND u.is_active = 1
         GROUP BY u.id
         ORDER BY active_jobs DESC, completed_jobs DESC, u.name ASC`,
        [workshopId]
      );

      const mostFrequentServices = db.all<{
        service_name: string;
        usage_count: number;
        total_revenue_paisa: number;
      }>(
        `SELECT l.description AS service_name,
                COUNT(*) AS usage_count,
                COALESCE(SUM(l.amount_paisa), 0) AS total_revenue_paisa
         FROM job_card_labour l
         JOIN job_cards j ON j.id = l.job_card_id
         WHERE j.workshop_id = ? AND j.status != 'cancelled'
         GROUP BY lower(l.description)
         ORDER BY usage_count DESC, total_revenue_paisa DESC
         LIMIT 12`,
        [workshopId]
      );

      return {
        range: { from, to },
        summary: {
          collectedPaymentsPaisa: collectedTotalRow?.total ?? 0,
          outstandingPaymentsPaisa: outstandingRow?.total ?? 0,
          outstandingInvoicesCount: outstandingRow?.count ?? 0,
          invoicedTotalPaisa: invoicedBreakdown?.invoiced_total_paisa ?? 0,
          labourRevenuePaisa: labourRevenue,
          partsRevenuePaisa: partsRevenue,
          partsCogsPaisa: partsCogs,
          partsPurchasesPaisa: partsPurchasedRow?.total ?? 0,
          estimatedGrossProfitPaisa,
          completedJobsCount: completedJobsRow?.cnt ?? 0,
        },
        dailyRevenue,
        weeklyRevenue,
        monthlyRevenue,
        collectedByMethod,
        outstandingInvoices,
        frequentVehicles,
        commonCategories,
        repeatCustomers,
        mechanicWorkload,
        mostFrequentServices,
      };
    },

    exportCsv(
      workshopId: number,
      kind: 'revenue' | 'invoices' | 'inventory' | 'job_cards',
      fromDate?: string,
      toDate?: string
    ): { filename: string; csv: string } {
      if (kind === 'revenue') {
        const rep = this.getOperationalReport(workshopId, fromDate, toDate);
        const rows = rep.dailyRevenue.map((d) => [
          d.day,
          d.payment_count,
          (d.collected_paisa / 100).toFixed(2),
        ]);
        return {
          filename: `garageflow-revenue-${rep.range.from}-to-${rep.range.to}.csv`,
          csv: toCsv(['Date (Asia/Karachi)', 'Payments Count', 'Collected (PKR)'], rows),
        };
      }

      if (kind === 'invoices') {
        const rows = db
          .all<{
            invoice_number: string;
            job_number: string;
            customer_name: string;
            issue_date: string;
            due_date: string;
            status: string;
            grand_total_paisa: number;
            paid_paisa: number;
            balance_paisa: number;
          }>(
            `SELECT i.invoice_number, j.job_number, c.name AS customer_name,
                    i.issue_date, i.due_date, i.status,
                    i.grand_total_paisa, i.paid_paisa, i.balance_paisa
             FROM invoices i
             JOIN job_cards j ON j.id = i.job_card_id
             JOIN customers c ON c.id = i.customer_id
             WHERE i.workshop_id = ?
             ORDER BY i.issue_date DESC`,
            [workshopId]
          )
          .map((r) => [
            r.invoice_number,
            r.job_number,
            r.customer_name,
            r.issue_date,
            r.due_date,
            r.status,
            (r.grand_total_paisa / 100).toFixed(2),
            (r.paid_paisa / 100).toFixed(2),
            (r.balance_paisa / 100).toFixed(2),
          ]);
        return {
          filename: `garageflow-invoices-${karachiDateString()}.csv`,
          csv: toCsv(
            [
              'Invoice #',
              'Job Card #',
              'Customer',
              'Issue Date',
              'Due Date',
              'Status',
              'Grand Total (PKR)',
              'Paid (PKR)',
              'Balance (PKR)',
            ],
            rows
          ),
        };
      }

      if (kind === 'inventory') {
        const rows = db
          .all<{
            sku: string;
            name: string;
            category: string;
            quantity_on_hand: number;
            reorder_level: number;
            purchase_cost_paisa: number;
            selling_price_paisa: number;
            supplier_name: string | null;
          }>(
            `SELECT sku, name, category, quantity_on_hand, reorder_level,
                    purchase_cost_paisa, selling_price_paisa, supplier_name
             FROM inventory_items
             WHERE workshop_id = ? AND is_active = 1
             ORDER BY name ASC`,
            [workshopId]
          )
          .map((r) => [
            r.sku,
            r.name,
            r.category,
            r.quantity_on_hand,
            r.reorder_level,
            (r.purchase_cost_paisa / 100).toFixed(2),
            (r.selling_price_paisa / 100).toFixed(2),
            r.supplier_name ?? '',
          ]);
        return {
          filename: `garageflow-inventory-${karachiDateString()}.csv`,
          csv: toCsv(
            [
              'SKU',
              'Part Name',
              'Category',
              'On Hand',
              'Reorder Level',
              'Purchase Cost (PKR)',
              'Selling Price (PKR)',
              'Supplier',
            ],
            rows
          ),
        };
      }

      const rows = db
        .all<{
          job_number: string;
          status: string;
          repair_category: string;
          customer_name: string;
          registration_number: string;
          make: string;
          model: string;
          mechanic_name: string | null;
          created_at: string;
        }>(
          `SELECT j.job_number, j.status, j.repair_category, c.name AS customer_name,
                  v.registration_number, v.make, v.model, u.name AS mechanic_name, j.created_at
           FROM job_cards j
           JOIN customers c ON c.id = j.customer_id
           JOIN vehicles v ON v.id = j.vehicle_id
           LEFT JOIN users u ON u.id = j.assigned_mechanic_id
           WHERE j.workshop_id = ?
           ORDER BY j.created_at DESC`,
          [workshopId]
        )
        .map((r) => [
          r.job_number,
          r.status,
          r.repair_category,
          r.customer_name,
          `${r.make} ${r.model} (${r.registration_number})`,
          r.mechanic_name ?? 'Unassigned',
          r.created_at,
        ]);
      return {
        filename: `garageflow-job-cards-${karachiDateString()}.csv`,
        csv: toCsv(
          ['Job #', 'Status', 'Category', 'Customer', 'Vehicle', 'Mechanic', 'Created At'],
          rows
        ),
      };
    },
  };
}
