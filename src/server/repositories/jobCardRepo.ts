import type { JobCardStatus, VehicleType } from '../../shared/types.js';
import type { DatabaseDriver, SqlParam } from '../db/driver.js';
import { AppError } from '../errors.js';

export interface JobCardListRow {
  id: number;
  workshop_id: number;
  job_number: string;
  appointment_id: number | null;
  customer_id: number;
  vehicle_id: number;
  assigned_mechanic_id: number | null;
  service_advisor_id: number | null;
  status: JobCardStatus;
  repair_category: string;
  customer_complaints: string;
  inspection_findings: string | null;
  repair_notes: string | null;
  odometer_reading: number | null;
  estimated_completion_at: string | null;
  actual_completion_at: string | null;
  awaiting_approval_since: string | null;
  ready_for_collection_since: string | null;
  delivered_at: string | null;
  created_at: string;
  updated_at: string;
  customer_name: string;
  customer_phone: string;
  registration_number: string;
  make: string;
  model: string;
  vehicle_type: VehicleType;
  mechanic_name: string | null;
  advisor_name: string | null;
  labour_total_paisa: number;
  parts_total_paisa: number;
  invoice_id: number | null;
  invoice_number: string | null;
  invoice_status: string | null;
}

function nextSequentialCode(
  db: DatabaseDriver,
  workshopId: number,
  prefix: string,
  configuredNext = 1
): string {
  const year = new Date().getUTCFullYear();
  const row = db.get<{ max_id: number | null }>(`SELECT MAX(id) AS max_id FROM job_cards`);
  const next = Math.max(configuredNext, (row?.max_id ?? 0) + 1);
  db.run('UPDATE workshops SET job_next_number = ? WHERE id = ?', [next + 1, workshopId]);
  return `${prefix}-${year}-${String(next).padStart(4, '0')}`;
}

export function createJobCardRepo(db: DatabaseDriver) {
  function logEvent(
    jobCardId: number,
    eventType: string,
    description: string,
    actor: { type: 'user' | 'customer' | 'system'; name: string; userId?: number | null },
    metadata?: unknown
  ) {
    db.run(
      `INSERT INTO job_card_events (
        job_card_id, event_type, description, actor_type, actor_name, actor_user_id, metadata_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        jobCardId,
        eventType,
        description,
        actor.type,
        actor.name,
        actor.userId ?? null,
        metadata === undefined ? null : JSON.stringify(metadata),
      ]
    );
  }

  return {
    list(
      workshopId: number,
      opts?: {
        status?: JobCardStatus;
        mechanicId?: number;
        search?: string;
        page?: number;
        pageSize?: number;
      }
    ): { items: JobCardListRow[]; total: number; page: number; pageSize: number } {
      const page = Math.max(1, opts?.page ?? 1);
      const pageSize = Math.min(100, Math.max(1, opts?.pageSize ?? 25));
      const offset = (page - 1) * pageSize;

      const conditions: string[] = ['j.workshop_id = ?'];
      const params: SqlParam[] = [workshopId];

      if (opts?.status) {
        conditions.push('j.status = ?');
        params.push(opts.status);
      }
      if (opts?.mechanicId) {
        conditions.push('j.assigned_mechanic_id = ?');
        params.push(opts.mechanicId);
      }
      if (opts?.search?.trim()) {
        const q = `%${opts.search.trim()}%`;
        conditions.push(
          '(j.job_number LIKE ? OR c.name LIKE ? OR c.phone LIKE ? OR v.registration_number LIKE ? OR v.make LIKE ? OR v.model LIKE ?)'
        );
        params.push(q, q, q, q, q, q);
      }

      const whereSql = conditions.join(' AND ');
      const countRow = db.get<{ total: number }>(
        `SELECT COUNT(*) AS total
         FROM job_cards j
         JOIN customers c ON c.id = j.customer_id
         JOIN vehicles v ON v.id = j.vehicle_id
         WHERE ${whereSql}`,
        params
      );

      const items = db.all<JobCardListRow>(
        `SELECT j.*,
                c.name AS customer_name, c.phone AS customer_phone,
                v.registration_number, v.make, v.model, v.vehicle_type,
                m.name AS mechanic_name,
                a.name AS advisor_name,
                COALESCE((SELECT SUM(l.amount_paisa) FROM job_card_labour l WHERE l.job_card_id = j.id), 0) AS labour_total_paisa,
                COALESCE((SELECT SUM(p.line_total_paisa) FROM job_card_parts p WHERE p.job_card_id = j.id), 0) AS parts_total_paisa,
                (SELECT inv.id FROM invoices inv WHERE inv.job_card_id = j.id AND inv.status != 'void' LIMIT 1) AS invoice_id,
                (SELECT inv.invoice_number FROM invoices inv WHERE inv.job_card_id = j.id AND inv.status != 'void' LIMIT 1) AS invoice_number,
                (SELECT inv.status FROM invoices inv WHERE inv.job_card_id = j.id AND inv.status != 'void' LIMIT 1) AS invoice_status
         FROM job_cards j
         JOIN customers c ON c.id = j.customer_id
         JOIN vehicles v ON v.id = j.vehicle_id
         LEFT JOIN users m ON m.id = j.assigned_mechanic_id
         LEFT JOIN users a ON a.id = j.service_advisor_id
         WHERE ${whereSql}
         ORDER BY j.created_at DESC, j.id DESC
         LIMIT ? OFFSET ?`,
        [...params, pageSize, offset]
      );

      return { items, total: countRow?.total ?? 0, page, pageSize };
    },

    getById(workshopId: number, jobCardId: number) {
      const job = db.get<JobCardListRow>(
        `SELECT j.*,
                c.name AS customer_name, c.phone AS customer_phone,
                v.registration_number, v.make, v.model, v.vehicle_type,
                m.name AS mechanic_name,
                a.name AS advisor_name,
                COALESCE((SELECT SUM(l.amount_paisa) FROM job_card_labour l WHERE l.job_card_id = j.id), 0) AS labour_total_paisa,
                COALESCE((SELECT SUM(p.line_total_paisa) FROM job_card_parts p WHERE p.job_card_id = j.id), 0) AS parts_total_paisa,
                (SELECT inv.id FROM invoices inv WHERE inv.job_card_id = j.id AND inv.status != 'void' LIMIT 1) AS invoice_id,
                (SELECT inv.invoice_number FROM invoices inv WHERE inv.job_card_id = j.id AND inv.status != 'void' LIMIT 1) AS invoice_number,
                (SELECT inv.status FROM invoices inv WHERE inv.job_card_id = j.id AND inv.status != 'void' LIMIT 1) AS invoice_status
         FROM job_cards j
         JOIN customers c ON c.id = j.customer_id
         JOIN vehicles v ON v.id = j.vehicle_id
         LEFT JOIN users m ON m.id = j.assigned_mechanic_id
         LEFT JOIN users a ON a.id = j.service_advisor_id
         WHERE j.id = ? AND j.workshop_id = ?`,
        [jobCardId, workshopId]
      );
      if (!job) {
        throw new AppError(404, 'JOB_CARD_NOT_FOUND', 'Job card not found.');
      }

      const customer = db.get('SELECT * FROM customers WHERE id = ?', [job.customer_id]);
      const vehicle = db.get('SELECT * FROM vehicles WHERE id = ?', [job.vehicle_id]);
      const labour = db.all(
        'SELECT * FROM job_card_labour WHERE job_card_id = ? ORDER BY id ASC',
        [jobCardId]
      );
      const parts = db.all(
        `SELECT p.*, i.unit
         FROM job_card_parts p
         JOIN inventory_items i ON i.id = p.inventory_item_id
         WHERE p.job_card_id = ?
         ORDER BY p.id ASC`,
        [jobCardId]
      );
      const estimates = db.all(
        'SELECT * FROM estimates WHERE job_card_id = ? ORDER BY id DESC',
        [jobCardId]
      );
      const events = db.all(
        'SELECT * FROM job_card_events WHERE job_card_id = ? ORDER BY created_at DESC, id DESC',
        [jobCardId]
      );
      const invoice = job.invoice_id
        ? db.get('SELECT * FROM invoices WHERE id = ?', [job.invoice_id])
        : null;

      return { job, customer, vehicle, labour, parts, estimates, events, invoice };
    },

    create(
      workshopId: number,
      input: {
        appointment_id?: number | null;
        customer_id: number;
        vehicle_id: number;
        assigned_mechanic_id?: number | null;
        service_advisor_id?: number | null;
        repair_category?: string;
        customer_complaints: string;
        inspection_findings?: string | null;
        repair_notes?: string | null;
        odometer_reading?: number | null;
        estimated_completion_at?: string | null;
        status?: JobCardStatus;
      },
      actor: { name: string; userId: number }
    ) {
      return db.transaction(() => {
        const workshop = db.get<{ job_prefix: string; job_next_number: number }>(
          'SELECT job_prefix, job_next_number FROM workshops WHERE id = ?',
          [workshopId]
        );
        const vehicle = db.get<{ id: number; customer_id: number; current_mileage: number }>(
          'SELECT id, customer_id, current_mileage FROM vehicles WHERE id = ? AND workshop_id = ?',
          [input.vehicle_id, workshopId]
        );
        if (!vehicle) {
          throw new AppError(404, 'VEHICLE_NOT_FOUND', 'Vehicle not found.');
        }
        if (vehicle.customer_id !== input.customer_id) {
          throw new AppError(
            400,
            'VEHICLE_CUSTOMER_MISMATCH',
            'Selected vehicle does not belong to the selected customer.'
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

        const jobNumber = nextSequentialCode(
          db,
          workshopId,
          workshop?.job_prefix ?? 'JC',
          workshop?.job_next_number ?? 1
        );
        const status: JobCardStatus = input.status ?? 'booked';
        const nowIso = new Date().toISOString();

        const res = db.run(
          `INSERT INTO job_cards (
            workshop_id, job_number, appointment_id, customer_id, vehicle_id,
            assigned_mechanic_id, service_advisor_id, status, repair_category,
            customer_complaints, inspection_findings, repair_notes, odometer_reading,
            estimated_completion_at, awaiting_approval_since, ready_for_collection_since
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            workshopId,
            jobNumber,
            input.appointment_id ?? null,
            input.customer_id,
            input.vehicle_id,
            input.assigned_mechanic_id ?? null,
            input.service_advisor_id ?? actor.userId,
            status,
            input.repair_category?.trim() || 'General Service',
            input.customer_complaints.trim(),
            input.inspection_findings?.trim() || null,
            input.repair_notes?.trim() || null,
            input.odometer_reading ?? vehicle.current_mileage,
            input.estimated_completion_at ?? null,
            status === 'awaiting_approval' ? nowIso : null,
            status === 'ready_for_collection' ? nowIso : null,
          ]
        );
        const jobCardId = Number(res.lastInsertRowid);

        if (
          input.odometer_reading !== undefined &&
          input.odometer_reading !== null &&
          input.odometer_reading > vehicle.current_mileage
        ) {
          db.run(
            `UPDATE vehicles SET current_mileage = ?, updated_at = datetime('now') WHERE id = ?`,
            [Math.round(input.odometer_reading), vehicle.id]
          );
        }

        logEvent(jobCardId, 'created', `Job card ${jobNumber} opened (${status}).`, {
          type: 'user',
          name: actor.name,
          userId: actor.userId,
        });

        return this.getById(workshopId, jobCardId);
      });
    },

    convertAppointmentToJobCard(
      workshopId: number,
      appointmentId: number,
      overrides: Partial<{
        assigned_mechanic_id: number | null;
        odometer_reading: number | null;
        repair_category: string;
        customer_complaints: string;
        registration_number: string;
        make: string;
        model: string;
        vehicle_type: VehicleType;
      }>,
      actor: { name: string; userId: number }
    ) {
      return db.transaction(() => {
        const appt = db.get<{
          id: number;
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
          expected_completion_at: string | null;
          status: string;
          notes: string | null;
          job_card_id: number | null;
        }>('SELECT * FROM appointments WHERE id = ? AND workshop_id = ?', [
          appointmentId,
          workshopId,
        ]);

        if (!appt) {
          throw new AppError(404, 'APPOINTMENT_NOT_FOUND', 'Appointment not found.');
        }
        if (appt.job_card_id || appt.status === 'converted') {
          throw new AppError(
            409,
            'ALREADY_CONVERTED',
            'This appointment has already been converted to a job card.'
          );
        }
        if (appt.status === 'cancelled') {
          throw new AppError(
            409,
            'APPOINTMENT_CANCELLED',
            'Cancelled appointments cannot be converted.'
          );
        }

        let customerId = appt.customer_id;
        if (!customerId) {
          const existingCust = db.get<{ id: number }>(
            'SELECT id FROM customers WHERE workshop_id = ? AND phone = ? LIMIT 1',
            [workshopId, appt.customer_phone]
          );
          if (existingCust) {
            customerId = existingCust.id;
          } else {
            const cRes = db.run(
              `INSERT INTO customers (workshop_id, name, phone, email) VALUES (?, ?, ?, ?)`,
              [workshopId, appt.customer_name, appt.customer_phone, appt.customer_email]
            );
            customerId = Number(cRes.lastInsertRowid);
          }
        }

        let vehicleId = appt.vehicle_id;
        if (!vehicleId) {
          const reg = (
            overrides.registration_number?.trim() ||
            `TMP-${appointmentId}`
          ).toUpperCase();
          const existingVeh = db.get<{ id: number }>(
            'SELECT id FROM vehicles WHERE workshop_id = ? AND upper(registration_number) = ?',
            [workshopId, reg]
          );
          if (existingVeh) {
            vehicleId = existingVeh.id;
          } else {
            const parts = appt.vehicle_summary.trim().split(/\s+/);
            const make = overrides.make?.trim() || parts[0] || 'Unknown';
            const model = overrides.model?.trim() || parts.slice(1).join(' ') || 'Vehicle';
            const vRes = db.run(
              `INSERT INTO vehicles (
                workshop_id, customer_id, registration_number, make, model, vehicle_type, current_mileage
              ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
              [
                workshopId,
                customerId,
                reg,
                make,
                model,
                overrides.vehicle_type ?? appt.vehicle_type ?? 'car',
                overrides.odometer_reading ?? 0,
              ]
            );
            vehicleId = Number(vRes.lastInsertRowid);
          }
        }

        const svc = appt.service_id
          ? db.get<{ category: string; name: string; default_labour_paisa: number; estimated_minutes: number }>(
              'SELECT category, name, default_labour_paisa, estimated_minutes FROM services_catalog WHERE id = ?',
              [appt.service_id]
            )
          : undefined;

        const created = this.create(
          workshopId,
          {
            appointment_id: appt.id,
            customer_id: customerId,
            vehicle_id: vehicleId,
            assigned_mechanic_id:
              overrides.assigned_mechanic_id === undefined
                ? appt.assigned_mechanic_id
                : overrides.assigned_mechanic_id,
            service_advisor_id: actor.userId,
            repair_category: overrides.repair_category || svc?.category || appt.service_type,
            customer_complaints:
              overrides.customer_complaints || appt.notes || `Booked service: ${appt.service_type}`,
            odometer_reading: overrides.odometer_reading ?? undefined,
            estimated_completion_at: appt.expected_completion_at,
            status: 'booked',
          },
          actor
        );

        if (svc && svc.default_labour_paisa > 0) {
          db.run(
            `INSERT INTO job_card_labour (
              job_card_id, service_id, description, hours, amount_paisa, created_by_user_id
            ) VALUES (?, ?, ?, ?, ?, ?)`,
            [
              created.job.id,
              appt.service_id,
              svc.name,
              Math.max(0.5, Number((svc.estimated_minutes / 60).toFixed(2))),
              svc.default_labour_paisa,
              actor.userId,
            ]
          );
        }

        db.run(
          `UPDATE appointments
           SET customer_id = ?, vehicle_id = ?, status = 'converted',
               job_card_id = ?, updated_at = datetime('now')
           WHERE id = ?`,
          [customerId, vehicleId, created.job.id, appointmentId]
        );

        logEvent(created.job.id, 'converted_from_appointment', `Converted from appointment #${appointmentId}.`, {
          type: 'user',
          name: actor.name,
          userId: actor.userId,
        });

        return this.getById(workshopId, created.job.id);
      });
    },

    update(
      workshopId: number,
      jobCardId: number,
      input: Partial<{
        assigned_mechanic_id: number | null;
        repair_category: string;
        customer_complaints: string;
        inspection_findings: string | null;
        repair_notes: string | null;
        odometer_reading: number | null;
        estimated_completion_at: string | null;
      }>,
      actor: { name: string; userId: number }
    ) {
      return db.transaction(() => {
        const current = this.getById(workshopId, jobCardId).job;
        if (input.assigned_mechanic_id) {
          const mech = db.get<{ id: number }>(
            'SELECT id FROM users WHERE id = ? AND workshop_id = ? AND is_active = 1',
            [input.assigned_mechanic_id, workshopId]
          );
          if (!mech) {
            throw new AppError(404, 'MECHANIC_NOT_FOUND', 'Assigned mechanic does not belong to this workshop.');
          }
        }
        db.run(
          `UPDATE job_cards
           SET assigned_mechanic_id = ?, repair_category = ?, customer_complaints = ?,
               inspection_findings = ?, repair_notes = ?, odometer_reading = ?,
               estimated_completion_at = ?, updated_at = datetime('now')
           WHERE id = ? AND workshop_id = ?`,
          [
            input.assigned_mechanic_id === undefined
              ? current.assigned_mechanic_id
              : input.assigned_mechanic_id,
            input.repair_category?.trim() ?? current.repair_category,
            input.customer_complaints?.trim() ?? current.customer_complaints,
            input.inspection_findings === undefined
              ? current.inspection_findings
              : input.inspection_findings,
            input.repair_notes === undefined ? current.repair_notes : input.repair_notes,
            input.odometer_reading === undefined
              ? current.odometer_reading
              : input.odometer_reading,
            input.estimated_completion_at === undefined
              ? current.estimated_completion_at
              : input.estimated_completion_at,
            jobCardId,
            workshopId,
          ]
        );

        if (
          input.odometer_reading !== undefined &&
          input.odometer_reading !== null &&
          input.odometer_reading > 0
        ) {
          db.run(
            `UPDATE vehicles
             SET current_mileage = MAX(current_mileage, ?), updated_at = datetime('now')
             WHERE id = ?`,
            [Math.round(input.odometer_reading), current.vehicle_id]
          );
        }

        if (
          input.assigned_mechanic_id !== undefined &&
          input.assigned_mechanic_id !== current.assigned_mechanic_id
        ) {
          const mech = input.assigned_mechanic_id
            ? db.get<{ name: string }>('SELECT name FROM users WHERE id = ?', [
                input.assigned_mechanic_id,
              ])
            : null;
          logEvent(
            jobCardId,
            'mechanic_assigned',
            mech ? `Assigned mechanic: ${mech.name}.` : 'Mechanic unassigned.',
            { type: 'user', name: actor.name, userId: actor.userId }
          );
        }

        if (input.inspection_findings !== undefined && input.inspection_findings !== current.inspection_findings) {
          logEvent(jobCardId, 'inspection_updated', 'Inspection findings updated.', {
            type: 'user',
            name: actor.name,
            userId: actor.userId,
          });
        }

        return this.getById(workshopId, jobCardId);
      });
    },

    updateStatus(
      workshopId: number,
      jobCardId: number,
      nextStatus: JobCardStatus,
      note: string | undefined,
      actor: { type: 'user' | 'customer' | 'system'; name: string; userId?: number | null }
    ) {
      return db.transaction(() => {
        const current = this.getById(workshopId, jobCardId).job;
        const nowIso = new Date().toISOString();

        const awaitingApprovalSince =
          nextStatus === 'awaiting_approval'
            ? current.awaiting_approval_since ?? nowIso
            : current.awaiting_approval_since;

        const readyForCollectionSince =
          nextStatus === 'ready_for_collection'
            ? current.ready_for_collection_since ?? nowIso
            : current.ready_for_collection_since;

        const actualCompletionAt =
          nextStatus === 'ready_for_collection' || nextStatus === 'delivered'
            ? current.actual_completion_at ?? nowIso
            : current.actual_completion_at;

        const deliveredAt =
          nextStatus === 'delivered' ? current.delivered_at ?? nowIso : current.delivered_at;

        db.run(
          `UPDATE job_cards
           SET status = ?, awaiting_approval_since = ?, ready_for_collection_since = ?,
               actual_completion_at = ?, delivered_at = ?, updated_at = datetime('now')
           WHERE id = ? AND workshop_id = ?`,
          [
            nextStatus,
            awaitingApprovalSince,
            readyForCollectionSince,
            actualCompletionAt,
            deliveredAt,
            jobCardId,
            workshopId,
          ]
        );

        const msg = note?.trim()
          ? `Status changed: ${current.status} → ${nextStatus} (${note.trim()}).`
          : `Status changed: ${current.status} → ${nextStatus}.`;
        logEvent(jobCardId, 'status_changed', msg, actor, {
          from: current.status,
          to: nextStatus,
        });

        return this.getById(workshopId, jobCardId);
      });
    },

    addLabour(
      workshopId: number,
      jobCardId: number,
      input: {
        service_id?: number | null;
        description: string;
        hours?: number;
        amount_paisa: number;
      },
      actor: { name: string; userId: number }
    ) {
      return db.transaction(() => {
        this.getById(workshopId, jobCardId);
        const amountPaisa = Math.max(0, Math.round(input.amount_paisa));
        db.run(
          `INSERT INTO job_card_labour (
            job_card_id, service_id, description, hours, amount_paisa, created_by_user_id
          ) VALUES (?, ?, ?, ?, ?, ?)`,
          [
            jobCardId,
            input.service_id ?? null,
            input.description.trim(),
            Math.max(0, input.hours ?? 1),
            amountPaisa,
            actor.userId,
          ]
        );
        logEvent(jobCardId, 'labour_added', `Labour added: ${input.description.trim()}.`, {
          type: 'user',
          name: actor.name,
          userId: actor.userId,
        });
        return this.getById(workshopId, jobCardId);
      });
    },

    removeLabour(
      workshopId: number,
      jobCardId: number,
      labourId: number,
      actor: { name: string; userId: number }
    ) {
      return db.transaction(() => {
        this.getById(workshopId, jobCardId);
        const existing = db.get<{ id: number; description: string }>(
          'SELECT id, description FROM job_card_labour WHERE id = ? AND job_card_id = ?',
          [labourId, jobCardId]
        );
        if (!existing) {
          throw new AppError(404, 'LABOUR_NOT_FOUND', 'Labour line not found.');
        }
        db.run('DELETE FROM job_card_labour WHERE id = ?', [labourId]);
        logEvent(jobCardId, 'labour_removed', `Labour removed: ${existing.description}.`, {
          type: 'user',
          name: actor.name,
          userId: actor.userId,
        });
        return this.getById(workshopId, jobCardId);
      });
    },

    addPart(
      workshopId: number,
      jobCardId: number,
      input: {
        inventory_item_id: number;
        quantity: number;
        unit_price_paisa?: number;
      },
      actor: { name: string; userId: number }
    ) {
      const qty = Math.round(input.quantity);
      if (qty <= 0) {
        throw new AppError(400, 'INVALID_QUANTITY', 'Part quantity must be at least 1.');
      }

      return db.transaction(() => {
        const detail = this.getById(workshopId, jobCardId);
        const item = db.get<{
          id: number;
          sku: string;
          name: string;
          purchase_cost_paisa: number;
          selling_price_paisa: number;
          quantity_on_hand: number;
          is_active: number;
        }>('SELECT * FROM inventory_items WHERE id = ? AND workshop_id = ?', [
          input.inventory_item_id,
          workshopId,
        ]);

        if (!item || item.is_active !== 1) {
          throw new AppError(404, 'PART_NOT_FOUND', 'Inventory part not found or inactive.');
        }
        if (item.quantity_on_hand < qty) {
          throw new AppError(
            409,
            'INSUFFICIENT_STOCK',
            `Insufficient stock for ${item.name} (${item.sku}): available ${item.quantity_on_hand}, requested ${qty}.`,
            { available: item.quantity_on_hand, requested: qty }
          );
        }

        const nextBalance = item.quantity_on_hand - qty;
        db.run(
          `UPDATE inventory_items
           SET quantity_on_hand = ?, updated_at = datetime('now')
           WHERE id = ? AND workshop_id = ?`,
          [nextBalance, item.id, workshopId]
        );

        const unitPrice =
          input.unit_price_paisa !== undefined
            ? Math.max(0, Math.round(input.unit_price_paisa))
            : item.selling_price_paisa;
        const lineTotal = unitPrice * qty;

        db.run(
          `INSERT INTO job_card_parts (
            job_card_id, inventory_item_id, sku_snapshot, part_name_snapshot,
            quantity, unit_cost_paisa, unit_price_paisa, line_total_paisa, added_by_user_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            jobCardId,
            item.id,
            item.sku,
            item.name,
            qty,
            item.purchase_cost_paisa,
            unitPrice,
            lineTotal,
            actor.userId,
          ]
        );

        db.run(
          `INSERT INTO stock_movements (
            workshop_id, inventory_item_id, movement_type, quantity_delta, balance_after,
            unit_cost_paisa, reference_type, reference_id, note, created_by_user_id
          ) VALUES (?, ?, 'job_consumption', ?, ?, ?, 'job_card', ?, ?, ?)`,
          [
            workshopId,
            item.id,
            -qty,
            nextBalance,
            item.purchase_cost_paisa,
            jobCardId,
            `Consumed on ${detail.job.job_number}`,
            actor.userId,
          ]
        );

        logEvent(
          jobCardId,
          'part_added',
          `Issued ${qty}x ${item.name} (${item.sku}) from inventory.`,
          { type: 'user', name: actor.name, userId: actor.userId },
          { inventoryItemId: item.id, quantity: qty, remainingStock: nextBalance }
        );

        return this.getById(workshopId, jobCardId);
      });
    },

    removePart(
      workshopId: number,
      jobCardId: number,
      jobPartId: number,
      actor: { name: string; userId: number }
    ) {
      return db.transaction(() => {
        const detail = this.getById(workshopId, jobCardId);
        const line = db.get<{
          id: number;
          inventory_item_id: number;
          sku_snapshot: string;
          part_name_snapshot: string;
          quantity: number;
          unit_cost_paisa: number;
        }>('SELECT * FROM job_card_parts WHERE id = ? AND job_card_id = ?', [
          jobPartId,
          jobCardId,
        ]);
        if (!line) {
          throw new AppError(404, 'JOB_PART_NOT_FOUND', 'Job card part line not found.');
        }

        const item = db.get<{ quantity_on_hand: number }>(
          'SELECT quantity_on_hand FROM inventory_items WHERE id = ?',
          [line.inventory_item_id]
        );
        const nextBalance = (item?.quantity_on_hand ?? 0) + line.quantity;

        db.run(
          `UPDATE inventory_items
           SET quantity_on_hand = ?, updated_at = datetime('now')
           WHERE id = ?`,
          [nextBalance, line.inventory_item_id]
        );

        db.run('DELETE FROM job_card_parts WHERE id = ?', [jobPartId]);

        db.run(
          `INSERT INTO stock_movements (
            workshop_id, inventory_item_id, movement_type, quantity_delta, balance_after,
            unit_cost_paisa, reference_type, reference_id, note, created_by_user_id
          ) VALUES (?, ?, 'job_return', ?, ?, ?, 'job_card', ?, ?, ?)`,
          [
            workshopId,
            line.inventory_item_id,
            line.quantity,
            nextBalance,
            line.unit_cost_paisa,
            jobCardId,
            `Returned from ${detail.job.job_number}`,
            actor.userId,
          ]
        );

        logEvent(
          jobCardId,
          'part_removed',
          `Returned ${line.quantity}x ${line.part_name_snapshot} (${line.sku_snapshot}) to stock.`,
          { type: 'user', name: actor.name, userId: actor.userId }
        );

        return this.getById(workshopId, jobCardId);
      });
    },
  };
}
