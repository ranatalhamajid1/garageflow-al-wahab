import { calculateTotals, formatPkr } from '../../shared/money.js';
import { buildWhatsAppUrl } from '../../shared/time.js';
import type { EstimateStatus } from '../../shared/types.js';
import { generateRandomToken, hashToken } from '../crypto.js';
import type { DatabaseDriver } from '../db/driver.js';
import { AppError } from '../errors.js';

export interface EstimateRow {
  id: number;
  workshop_id: number;
  estimate_number: string;
  job_card_id: number;
  approval_token: string;
  status: EstimateStatus;
  labour_total_paisa: number;
  parts_total_paisa: number;
  subtotal_paisa: number;
  discount_paisa: number;
  tax_rate_bps: number;
  tax_paisa: number;
  grand_total_paisa: number;
  customer_feedback: string | null;
  notes: string | null;
  sent_at: string | null;
  responded_at: string | null;
  expires_at: string | null;
  created_by_user_id: number | null;
  created_at: string;
}

export function createEstimateRepo(db: DatabaseDriver) {
  function nextEstimateNumber(workshopId: number, prefix: string, configuredNext: number): string {
    const year = new Date().getUTCFullYear();
    const row = db.get<{ max_id: number | null }>('SELECT MAX(id) AS max_id FROM estimates');
    const next = Math.max(configuredNext, (row?.max_id ?? 0) + 1);
    db.run('UPDATE workshops SET estimate_next_number = ? WHERE id = ?', [next + 1, workshopId]);
    return `${prefix}-${year}-${String(next).padStart(4, '0')}`;
  }

  return {
    list(workshopId: number, jobCardId?: number) {
      if (jobCardId) {
        return db.all(
          `SELECT e.*, j.job_number, c.name AS customer_name, c.phone AS customer_phone,
                  v.registration_number, v.make, v.model
           FROM estimates e
           JOIN job_cards j ON j.id = e.job_card_id
           JOIN customers c ON c.id = j.customer_id
           JOIN vehicles v ON v.id = j.vehicle_id
           WHERE e.workshop_id = ? AND e.job_card_id = ?
           ORDER BY e.created_at DESC, e.id DESC`,
          [workshopId, jobCardId]
        );
      }
      return db.all(
        `SELECT e.*, j.job_number, c.name AS customer_name, c.phone AS customer_phone,
                v.registration_number, v.make, v.model
         FROM estimates e
         JOIN job_cards j ON j.id = e.job_card_id
         JOIN customers c ON c.id = j.customer_id
         JOIN vehicles v ON v.id = j.vehicle_id
         WHERE e.workshop_id = ?
         ORDER BY e.created_at DESC, e.id DESC`,
        [workshopId]
      );
    },

    getById(workshopId: number, estimateId: number) {
      const estimate = db.get<EstimateRow>(
        'SELECT * FROM estimates WHERE id = ? AND workshop_id = ?',
        [estimateId, workshopId]
      );
      if (!estimate) {
        throw new AppError(404, 'ESTIMATE_NOT_FOUND', 'Estimate not found.');
      }
      const items = db.all('SELECT * FROM estimate_items WHERE estimate_id = ? ORDER BY id ASC', [
        estimateId,
      ]);
      const job = db.get(
        `SELECT j.id, j.job_number, j.status, c.name AS customer_name, c.phone AS customer_phone,
                v.registration_number, v.make, v.model
         FROM job_cards j
         JOIN customers c ON c.id = j.customer_id
         JOIN vehicles v ON v.id = j.vehicle_id
         WHERE j.id = ?`,
        [estimate.job_card_id]
      );
      return { estimate, items, job };
    },

    createFromJobCard(
      workshopId: number,
      jobCardId: number,
      input: {
        discount_paisa?: number;
        tax_rate_bps?: number;
        notes?: string | null;
        send_immediately?: boolean;
      },
      actor: { name: string; userId: number }
    ) {
      return db.transaction(() => {
        const workshop = db.get<{
          estimate_prefix: string;
          estimate_next_number: number;
          tax_rate_bps: number;
          name: string;
        }>('SELECT estimate_prefix, estimate_next_number, tax_rate_bps, name FROM workshops WHERE id = ?', [
          workshopId,
        ]);
        const job = db.get<{
          id: number;
          job_number: string;
          customer_id: number;
          status: string;
          awaiting_approval_since: string | null;
        }>(
          'SELECT id, job_number, customer_id, status, awaiting_approval_since FROM job_cards WHERE id = ? AND workshop_id = ?',
          [jobCardId, workshopId]
        );
        if (!job) {
          throw new AppError(404, 'JOB_CARD_NOT_FOUND', 'Job card not found.');
        }

        const labourRows = db.all<{
          description: string;
          hours: number;
          amount_paisa: number;
        }>('SELECT description, hours, amount_paisa FROM job_card_labour WHERE job_card_id = ?', [
          jobCardId,
        ]);
        const partRows = db.all<{
          part_name_snapshot: string;
          sku_snapshot: string;
          quantity: number;
          unit_price_paisa: number;
          line_total_paisa: number;
        }>(
          'SELECT part_name_snapshot, sku_snapshot, quantity, unit_price_paisa, line_total_paisa FROM job_card_parts WHERE job_card_id = ?',
          [jobCardId]
        );

        if (labourRows.length === 0 && partRows.length === 0) {
          throw new AppError(
            400,
            'EMPTY_ESTIMATE',
            'Add at least one labour charge or spare part before generating an estimate.'
          );
        }

        const labourPaisa = labourRows.reduce((sum, row) => sum + row.amount_paisa, 0);
        const partsPaisa = partRows.reduce((sum, row) => sum + row.line_total_paisa, 0);
        const totals = calculateTotals({
          labourPaisa,
          partsPaisa,
          discountPaisa: input.discount_paisa ?? 0,
          taxRateBps: input.tax_rate_bps ?? workshop?.tax_rate_bps ?? 1600,
        });

        // Supersede previous open estimates for the same job card
        db.run(
          `UPDATE estimates
           SET status = 'superseded'
           WHERE job_card_id = ? AND status IN ('draft', 'sent')`,
          [jobCardId]
        );

        const estimateNumber = nextEstimateNumber(
          workshopId,
          workshop?.estimate_prefix ?? 'EST',
          workshop?.estimate_next_number ?? 1
        );
        const approvalToken = generateRandomToken(32);
        const approvalTokenHash = hashToken(approvalToken);
        const sendNow = input.send_immediately !== false;
        const nowIso = new Date().toISOString();
        const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

        const res = db.run(
          `INSERT INTO estimates (
            workshop_id, estimate_number, job_card_id, approval_token, approval_token_hash, status,
            labour_total_paisa, parts_total_paisa, subtotal_paisa, discount_paisa,
            tax_rate_bps, tax_paisa, grand_total_paisa, notes, sent_at, expires_at, created_by_user_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            workshopId,
            estimateNumber,
            jobCardId,
            approvalToken,
            approvalTokenHash,
            sendNow ? 'sent' : 'draft',
            totals.labourPaisa,
            totals.partsPaisa,
            totals.subtotalPaisa,
            totals.discountPaisa,
            totals.taxRateBps,
            totals.taxPaisa,
            totals.grandTotalPaisa,
            input.notes?.trim() || null,
            sendNow ? nowIso : null,
            expiresAt,
            actor.userId,
          ]
        );
        const estimateId = Number(res.lastInsertRowid);

        for (const l of labourRows) {
          db.run(
            `INSERT INTO estimate_items (
              estimate_id, item_type, description, quantity, unit_price_paisa, line_total_paisa
            ) VALUES (?, 'labour', ?, ?, ?, ?)`,
            [estimateId, l.description, l.hours || 1, l.amount_paisa, l.amount_paisa]
          );
        }
        for (const p of partRows) {
          db.run(
            `INSERT INTO estimate_items (
              estimate_id, item_type, description, quantity, unit_price_paisa, line_total_paisa
            ) VALUES (?, 'part', ?, ?, ?, ?)`,
            [
              estimateId,
              `${p.part_name_snapshot} (${p.sku_snapshot})`,
              p.quantity,
              p.unit_price_paisa,
              p.line_total_paisa,
            ]
          );
        }

        if (sendNow && (job.status === 'booked' || job.status === 'inspection')) {
          db.run(
            `UPDATE job_cards
             SET status = 'awaiting_approval',
                 awaiting_approval_since = COALESCE(awaiting_approval_since, ?),
                 updated_at = datetime('now')
             WHERE id = ?`,
            [nowIso, jobCardId]
          );
        }

        db.run(
          `INSERT INTO job_card_events (
            job_card_id, event_type, description, actor_type, actor_name, actor_user_id
          ) VALUES (?, 'estimate_created', ?, 'user', ?, ?)`,
          [
            jobCardId,
            `Estimate ${estimateNumber} created (${formatPkr(totals.grandTotalPaisa)}).`,
            actor.name,
            actor.userId,
          ]
        );

        return this.getById(workshopId, estimateId);
      });
    },

    markSent(workshopId: number, estimateId: number, actor: { name: string; userId: number }) {
      return db.transaction(() => {
        const { estimate } = this.getById(workshopId, estimateId);
        if (estimate.status === 'approved' || estimate.status === 'superseded') {
          throw new AppError(
            409,
            'INVALID_ESTIMATE_STATE',
            `Cannot send an ${estimate.status} estimate.`
          );
        }
        const nowIso = new Date().toISOString();
        const refreshedExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
        db.run(
          `UPDATE estimates
           SET status = 'sent',
               sent_at = COALESCE(sent_at, ?),
               expires_at = COALESCE(expires_at, ?)
           WHERE id = ?`,
          [nowIso, refreshedExpiry, estimateId]
        );
        db.run(
          `UPDATE job_cards
           SET status = CASE WHEN status IN ('booked', 'inspection') THEN 'awaiting_approval' ELSE status END,
               awaiting_approval_since = COALESCE(awaiting_approval_since, ?),
               updated_at = datetime('now')
           WHERE id = ?`,
          [nowIso, estimate.job_card_id]
        );
        db.run(
          `INSERT INTO job_card_events (
            job_card_id, event_type, description, actor_type, actor_name, actor_user_id
          ) VALUES (?, 'estimate_sent', ?, 'user', ?, ?)`,
          [
            estimate.job_card_id,
            `Estimate ${estimate.estimate_number} sent to customer.`,
            actor.name,
            actor.userId,
          ]
        );
        return this.getById(workshopId, estimateId);
      });
    },

    getPublicByToken(token: string) {
      const cleanToken = token.trim();
      if (!cleanToken || cleanToken.length < 12 || cleanToken.length > 128) {
        throw new AppError(404, 'ESTIMATE_NOT_FOUND', 'Approval link is invalid or expired.');
      }
      const tokenHash = hashToken(cleanToken);
      const row = db.get<{
        id: number;
        workshop_id: number;
        estimate_number: string;
        job_card_id: number;
        status: EstimateStatus;
        labour_total_paisa: number;
        parts_total_paisa: number;
        subtotal_paisa: number;
        discount_paisa: number;
        tax_rate_bps: number;
        tax_paisa: number;
        grand_total_paisa: number;
        customer_feedback: string | null;
        notes: string | null;
        sent_at: string | null;
        responded_at: string | null;
        expires_at: string | null;
        workshop_name: string;
        workshop_city: string;
        workshop_address: string;
        workshop_phone: string;
        workshop_currency: string;
        workshop_logo_url: string | null;
        tax_label: string;
        job_number: string;
        customer_complaints: string;
        inspection_findings: string | null;
        customer_name: string;
        registration_number: string;
        make: string;
        model: string;
        year: number | null;
        vehicle_type: string;
      }>(
        `SELECT e.id, e.workshop_id, e.estimate_number, e.job_card_id, e.status,
                e.labour_total_paisa, e.parts_total_paisa, e.subtotal_paisa,
                e.discount_paisa, e.tax_rate_bps, e.tax_paisa, e.grand_total_paisa,
                e.customer_feedback, e.notes, e.sent_at, e.responded_at, e.expires_at,
                w.name AS workshop_name, w.city AS workshop_city, w.address AS workshop_address,
                w.phone AS workshop_phone, w.currency AS workshop_currency,
                w.logo_data_url AS workshop_logo_url, w.tax_label,
                j.job_number, j.customer_complaints, j.inspection_findings,
                c.name AS customer_name,
                v.registration_number, v.make, v.model, v.year, v.vehicle_type
         FROM estimates e
         JOIN workshops w ON w.id = e.workshop_id
         JOIN job_cards j ON j.id = e.job_card_id
         JOIN customers c ON c.id = j.customer_id
         JOIN vehicles v ON v.id = j.vehicle_id
         WHERE e.approval_token_hash = ? OR e.approval_token = ?`,
        [tokenHash, cleanToken]
      );
      if (!row) {
        throw new AppError(404, 'ESTIMATE_NOT_FOUND', 'Approval link is invalid or expired.');
      }

      const isExpired = Boolean(
        row.expires_at &&
          row.status === 'sent' &&
          new Date(row.expires_at).getTime() <= Date.now()
      );

      const items = db.all(
        'SELECT id, item_type, description, quantity, unit_price_paisa, line_total_paisa FROM estimate_items WHERE estimate_id = ? ORDER BY id ASC',
        [row.id]
      );
      return {
        estimate: {
          ...row,
          is_expired: isExpired,
        },
        items,
      };
    },

    respondByToken(
      token: string,
      decision: 'approved' | 'rejected',
      feedback?: string | null
    ) {
      return db.transaction(() => {
        const publicData = this.getPublicByToken(token);
        const est = publicData.estimate;

        if (est.status === 'draft') {
          throw new AppError(
            409,
            'ESTIMATE_NOT_SENT',
            'This estimate has not been sent for customer approval yet.'
          );
        }
        if (est.status === 'superseded') {
          throw new AppError(
            409,
            'ESTIMATE_SUPERSEDED',
            'A newer estimate has been issued for this job. Please request the latest link.'
          );
        }
        if (est.status === 'approved' || est.status === 'rejected') {
          throw new AppError(
            409,
            'ESTIMATE_ALREADY_RESPONDED',
            `This estimate was already ${est.status}.`
          );
        }
        if (est.is_expired || (est.expires_at && new Date(est.expires_at).getTime() <= Date.now())) {
          throw new AppError(
            410,
            'ESTIMATE_EXPIRED',
            'This approval link has expired. Please contact the workshop for a fresh estimate.'
          );
        }

        const nowIso = new Date().toISOString();
        const cleanFeedback = feedback?.trim() || null;

        db.run(
          `UPDATE estimates
           SET status = ?, customer_feedback = ?, responded_at = ?
           WHERE id = ?`,
          [decision, cleanFeedback, nowIso, est.id]
        );

        const nextJobStatus = decision === 'approved' ? 'in_progress' : 'inspection';
        db.run(
          `UPDATE job_cards
           SET status = ?, updated_at = datetime('now')
           WHERE id = ? AND status IN ('booked', 'inspection', 'awaiting_approval')`,
          [nextJobStatus, est.job_card_id]
        );

        db.run(
          `INSERT INTO job_card_events (
            job_card_id, event_type, description, actor_type, actor_name, metadata_json
          ) VALUES (?, ?, ?, 'customer', ?, ?)`,
          [
            est.job_card_id,
            decision === 'approved' ? 'estimate_approved' : 'estimate_rejected',
            `Customer ${decision} estimate ${est.estimate_number}${cleanFeedback ? `: "${cleanFeedback}"` : '.'}`,
            est.customer_name,
            JSON.stringify({ estimateId: est.id, decision, feedback: cleanFeedback }),
          ]
        );

        const cust = db.get<{ id: number; phone: string }>(
          `SELECT c.id, c.phone FROM customers c
           JOIN job_cards j ON j.customer_id = c.id
           WHERE j.id = ?`,
          [est.job_card_id]
        );

        db.run(
          `INSERT OR IGNORE INTO notifications (
            workshop_id, rule_key, dedupe_key, severity, title, message,
            entity_type, entity_id, customer_id, whatsapp_url
          ) VALUES (?, 'approval_followup', ?, ?, ?, ?, 'job_card', ?, ?, ?)`,
          [
            est.workshop_id,
            `estimate-response:${est.id}:${decision}`,
            decision === 'approved' ? 'info' : 'warning',
            `Estimate ${est.estimate_number} ${decision}`,
            `${est.customer_name} (${est.registration_number}) ${decision} ${est.estimate_number} for ${formatPkr(est.grand_total_paisa)}${cleanFeedback ? `. Feedback: ${cleanFeedback}` : '.'}`,
            est.job_card_id,
            cust?.id ?? null,
            buildWhatsAppUrl(
              cust?.phone,
              `Thank you ${est.customer_name}, we received your ${decision} response for ${est.estimate_number} (${est.registration_number}).`
            ),
          ]
        );

        return this.getPublicByToken(token);
      });
    },
  };
}
