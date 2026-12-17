import { formatPkr } from '../../shared/money.js';
import {
  addDaysToDateString,
  buildWhatsAppUrl,
  karachiDateString,
  karachiDayBoundsUtc,
  karachiHour,
} from '../../shared/time.js';
import {
  mergeWorkshopTemplates,
  renderWhatsAppTemplate,
  type WhatsAppLanguage,
} from '../../shared/templates.js';
import type { AutomationRuleKey } from '../../shared/types.js';
import type { DatabaseDriver } from '../db/driver.js';
import { createAutomationRepo } from '../repositories/automationRepo.js';
import { sendOptionalEmail } from './email.js';

export interface DefaultRuleSeed {
  ruleKey: AutomationRuleKey;
  name: string;
  description: string;
  config: Record<string, unknown>;
}

export const DEFAULT_AUTOMATION_RULES: DefaultRuleSeed[] = [
  {
    ruleKey: 'appointment_reminder',
    name: 'Appointment Reminders (24h & 2h)',
    description:
      'Detects upcoming confirmed appointments 24 hours and 2 hours ahead (Asia/Karachi) and creates WhatsApp click-to-chat reminders without duplicates.',
    config: { leadHours: [24, 2] },
  },
  {
    ruleKey: 'approval_followup',
    name: 'Estimate Approval Follow-up',
    description:
      'Flags job cards stuck in Awaiting Approval beyond the configured threshold (default 3 hours) so advisors can follow up.',
    config: { thresholdHours: 3 },
  },
  {
    ruleKey: 'low_stock_detection',
    name: 'Low Stock Threshold Alerts',
    description:
      'Detects active spare parts whose on-hand quantity reaches or drops below their reorder level.',
    config: {},
  },
  {
    ruleKey: 'vehicle_collection_reminder',
    name: 'Vehicle Collection Reminder',
    description:
      'Generates reminders when a completed vehicle remains Ready for Collection longer than 24 hours.',
    config: { thresholdHours: 24 },
  },
  {
    ruleKey: 'outstanding_invoice',
    name: 'Overdue Invoice Daily Alerts',
    description:
      'Marks unpaid or partial invoices past their due date as overdue and creates daily collection alerts until paid.',
    config: {},
  },
  {
    ruleKey: 'service_retention',
    name: 'Service Retention Follow-up',
    description:
      'Reminds service advisors to invite returning customers at 30, 60, and 90 days after their last delivered job.',
    config: { intervalsDays: [30, 60, 90] },
  },
  {
    ruleKey: 'daily_business_summary',
    name: 'Daily Workshop Summary',
    description:
      'Compiles end-of-day appointments, completed jobs, collected payments, and pending actions in Asia/Karachi time.',
    config: { summaryHour: 19 },
  },
];

export function ensureDefaultAutomationRules(db: DatabaseDriver, workshopId: number): void {
  for (const rule of DEFAULT_AUTOMATION_RULES) {
    db.run(
      `INSERT OR IGNORE INTO automation_rules (
        workshop_id, rule_key, name, description, is_enabled, config_json
      ) VALUES (?, ?, ?, ?, 1, ?)`,
      [workshopId, rule.ruleKey, rule.name, rule.description, JSON.stringify(rule.config)]
    );
  }
}

export interface RuleExecutionSummary {
  ruleKey: AutomationRuleKey;
  status: 'success' | 'failed' | 'skipped_disabled';
  itemsProcessed: number;
  notificationsCreated: number;
  errorMessage?: string;
}

export function createAutomationEngine(db: DatabaseDriver) {
  const repo = createAutomationRepo(db);

  async function executeSingleRule(
    workshopId: number,
    ruleKey: AutomationRuleKey,
    triggerSource: 'scheduler' | 'manual' | 'startup_catchup',
    now: Date,
    ignoreDisabled: boolean
  ): Promise<RuleExecutionSummary> {
    const rule = repo.getRule(workshopId, ruleKey);
    if (rule.is_enabled !== 1 && !ignoreDisabled) {
      return {
        ruleKey,
        status: 'skipped_disabled',
        itemsProcessed: 0,
        notificationsCreated: 0,
      };
    }

    const startedAt = now.toISOString();
    let itemsProcessed = 0;
    let notificationsCreated = 0;

    try {
      const workshop = db.get<{
        name: string;
        email: string | null;
        message_language: WhatsAppLanguage;
        whatsapp_templates_json: string | null;
      }>(
        'SELECT name, email, message_language, whatsapp_templates_json FROM workshops WHERE id = ?',
        [workshopId]
      );
      const workshopName = workshop?.name ?? 'Al Wahab Workshop';
      const msgLang: WhatsAppLanguage = workshop?.message_language === 'ur' ? 'ur' : 'en';
      const templates = mergeWorkshopTemplates(workshop?.whatsapp_templates_json);
      const config = JSON.parse(rule.config_json) as Record<string, unknown>;
      const todayKarachi = karachiDateString(now);

      if (ruleKey === 'appointment_reminder') {
        const leadHours = Array.isArray(config.leadHours)
          ? (config.leadHours as number[])
          : [24, 2];

        const upcoming = db.all<{
          id: number;
          customer_id: number | null;
          customer_name: string;
          customer_phone: string;
          customer_email: string | null;
          whatsapp_opt_in: number | null;
          vehicle_summary: string;
          service_type: string;
          scheduled_start: string;
        }>(
          `SELECT a.id, a.customer_id, a.customer_name, a.customer_phone, a.customer_email,
                  c.whatsapp_opt_in, a.vehicle_summary, a.service_type, a.scheduled_start
           FROM appointments a
           LEFT JOIN customers c ON c.id = a.customer_id
           WHERE a.workshop_id = ?
             AND a.status IN ('requested', 'confirmed')
             AND a.scheduled_start >= ?
             AND a.scheduled_start <= ?`,
          [
            workshopId,
            now.toISOString(),
            new Date(now.getTime() + 25 * 60 * 60 * 1000).toISOString(),
          ]
        );

        itemsProcessed = upcoming.length;
        for (const appt of upcoming) {
          const hoursUntil = (new Date(appt.scheduled_start).getTime() - now.getTime()) / 3600000;
          for (const windowHours of leadHours.sort((a, b) => a - b)) {
            if (hoursUntil <= windowHours && hoursUntil > 0) {
              const dedupeKey = `appt-${windowHours}h:${appt.id}`;
              const timeLabel = new Intl.DateTimeFormat('en-PK', {
                timeZone: 'Asia/Karachi',
                dateStyle: 'medium',
                timeStyle: 'short',
              }).format(new Date(appt.scheduled_start));
              const msg = renderWhatsAppTemplate(templates, msgLang, 'appointment_reminder', {
                workshop_name: workshopName,
                customer_name: appt.customer_name,
                vehicle: appt.vehicle_summary,
                service: appt.service_type,
                time: timeLabel,
              });
              const emailRes = await sendOptionalEmail({
                to: appt.customer_email,
                subject: `Appointment Reminder (${windowHours}h) — ${workshopName}`,
                text: msg,
              });
              const canWhatsApp = appt.whatsapp_opt_in !== 0;
              const created = repo.createNotificationIdempotent({
                workshopId,
                ruleKey,
                dedupeKey,
                severity: windowHours <= 2 ? 'warning' : 'info',
                title: `${windowHours}h Appointment Reminder: ${appt.customer_name}`,
                message: `${appt.vehicle_summary} (${appt.service_type}) at ${timeLabel}.`,
                entityType: 'appointment',
                entityId: appt.id,
                customerId: appt.customer_id,
                whatsappUrl: canWhatsApp ? buildWhatsAppUrl(appt.customer_phone, msg) : null,
                emailStatus: emailRes.status,
              });
              if (created.created) notificationsCreated += 1;
            }
          }
        }
      } else if (ruleKey === 'approval_followup') {
        const thresholdHours = Number(config.thresholdHours ?? 3);
        const cutoffIso = new Date(now.getTime() - thresholdHours * 3600000).toISOString();
        const jobs = db.all<{
          id: number;
          job_number: string;
          customer_id: number;
          customer_name: string;
          customer_phone: string;
          customer_email: string | null;
          whatsapp_opt_in: number;
          registration_number: string;
          make: string;
          model: string;
          awaiting_approval_since: string;
          estimate_number: string | null;
          grand_total_paisa: number | null;
        }>(
          `SELECT j.id, j.job_number, j.customer_id, c.name AS customer_name, c.phone AS customer_phone,
                  c.email AS customer_email, c.whatsapp_opt_in, v.registration_number, v.make, v.model,
                  j.awaiting_approval_since, e.estimate_number, e.grand_total_paisa
           FROM job_cards j
           JOIN customers c ON c.id = j.customer_id
           JOIN vehicles v ON v.id = j.vehicle_id
           LEFT JOIN estimates e ON e.job_card_id = j.id AND e.status = 'sent'
           WHERE j.workshop_id = ?
             AND j.status = 'awaiting_approval'
             AND j.awaiting_approval_since IS NOT NULL
             AND j.awaiting_approval_since <= ?`,
          [workshopId, cutoffIso]
        );
        itemsProcessed = jobs.length;
        for (const job of jobs) {
          const totalText =
            job.grand_total_paisa !== null ? formatPkr(job.grand_total_paisa) : 'pending quote';
          const waMsg = renderWhatsAppTemplate(templates, msgLang, 'estimate_approval', {
            workshop_name: workshopName,
            customer_name: job.customer_name,
            vehicle: `${job.make} ${job.model} (${job.registration_number})`,
            job_number: job.job_number,
            estimate_number: job.estimate_number ?? '',
            amount: totalText,
            approval_link: '',
          });
          const emailRes = await sendOptionalEmail({
            to: job.customer_email,
            subject: `Estimate Follow-up: ${job.job_number} — ${workshopName}`,
            text: waMsg,
          });
          const created = repo.createNotificationIdempotent({
            workshopId,
            ruleKey,
            dedupeKey: `approval-followup:${job.id}:${todayKarachi}`,
            severity: 'warning',
            title: `Approval Follow-up Needed: ${job.job_number}`,
            message: `${job.customer_name} (${job.registration_number}) has been awaiting approval > ${thresholdHours}h (${totalText}).`,
            entityType: 'job_card',
            entityId: job.id,
            customerId: job.customer_id,
            whatsappUrl:
              job.whatsapp_opt_in !== 0 ? buildWhatsAppUrl(job.customer_phone, waMsg) : null,
            emailStatus: emailRes.status,
          });
          if (created.created) notificationsCreated += 1;
        }
      } else if (ruleKey === 'low_stock_detection') {
        const lowParts = db.all<{
          id: number;
          sku: string;
          name: string;
          quantity_on_hand: number;
          reorder_level: number;
          unit: string;
          supplier_name: string | null;
          supplier_phone: string | null;
        }>(
          `SELECT id, sku, name, quantity_on_hand, reorder_level, unit, supplier_name, supplier_phone
           FROM inventory_items
           WHERE workshop_id = ? AND is_active = 1 AND quantity_on_hand <= reorder_level`,
          [workshopId]
        );
        itemsProcessed = lowParts.length;
        for (const part of lowParts) {
          const supplierMsg = `Hello ${part.supplier_name ?? 'Supplier'}, ${workshopName} needs restock for ${part.name} (${part.sku}). Current balance: ${part.quantity_on_hand} ${part.unit}.`;
          const created = repo.createNotificationIdempotent({
            workshopId,
            ruleKey,
            dedupeKey: `low-stock:${part.id}:${todayKarachi}`,
            severity: part.quantity_on_hand === 0 ? 'urgent' : 'warning',
            title: `Low Stock: ${part.name} (${part.sku})`,
            message: `On hand: ${part.quantity_on_hand} ${part.unit} (reorder threshold: ${part.reorder_level}).${part.supplier_name ? ` Supplier: ${part.supplier_name}.` : ''}`,
            entityType: 'inventory_item',
            entityId: part.id,
            whatsappUrl: buildWhatsAppUrl(part.supplier_phone, supplierMsg),
          });
          if (created.created) notificationsCreated += 1;
        }
      } else if (ruleKey === 'vehicle_collection_reminder') {
        const thresholdHours = Number(config.thresholdHours ?? 24);
        const cutoffIso = new Date(now.getTime() - thresholdHours * 3600000).toISOString();
        const jobs = db.all<{
          id: number;
          job_number: string;
          customer_id: number;
          customer_name: string;
          customer_phone: string;
          customer_email: string | null;
          whatsapp_opt_in: number;
          registration_number: string;
          make: string;
          model: string;
          ready_for_collection_since: string;
        }>(
          `SELECT j.id, j.job_number, j.customer_id, c.name AS customer_name, c.phone AS customer_phone,
                  c.email AS customer_email, c.whatsapp_opt_in, v.registration_number, v.make, v.model,
                  j.ready_for_collection_since
           FROM job_cards j
           JOIN customers c ON c.id = j.customer_id
           JOIN vehicles v ON v.id = j.vehicle_id
           WHERE j.workshop_id = ?
             AND j.status = 'ready_for_collection'
             AND j.ready_for_collection_since IS NOT NULL
             AND j.ready_for_collection_since <= ?`,
          [workshopId, cutoffIso]
        );
        itemsProcessed = jobs.length;
        for (const job of jobs) {
          const waMsg = renderWhatsAppTemplate(templates, msgLang, 'vehicle_collection', {
            workshop_name: workshopName,
            customer_name: job.customer_name,
            vehicle: `${job.make} ${job.model} (${job.registration_number})`,
            job_number: job.job_number,
          });
          const emailRes = await sendOptionalEmail({
            to: job.customer_email,
            subject: `Vehicle Ready for Collection: ${job.registration_number} — ${workshopName}`,
            text: waMsg,
          });
          const created = repo.createNotificationIdempotent({
            workshopId,
            ruleKey,
            dedupeKey: `collection:${job.id}:${todayKarachi}`,
            severity: 'warning',
            title: `Uncollected Vehicle (> ${thresholdHours}h): ${job.registration_number}`,
            message: `${job.customer_name} has not collected ${job.make} ${job.model} (${job.job_number}).`,
            entityType: 'job_card',
            entityId: job.id,
            customerId: job.customer_id,
            whatsappUrl:
              job.whatsapp_opt_in !== 0 ? buildWhatsAppUrl(job.customer_phone, waMsg) : null,
            emailStatus: emailRes.status,
          });
          if (created.created) notificationsCreated += 1;
        }
      } else if (ruleKey === 'outstanding_invoice') {
        const overdue = db.all<{
          id: number;
          invoice_number: string;
          customer_id: number;
          customer_name: string;
          customer_phone: string;
          customer_email: string | null;
          whatsapp_opt_in: number;
          due_date: string;
          balance_paisa: number;
          status: string;
        }>(
          `SELECT i.id, i.invoice_number, i.customer_id, c.name AS customer_name, c.phone AS customer_phone,
                  c.email AS customer_email, c.whatsapp_opt_in, i.due_date, i.balance_paisa, i.status
           FROM invoices i
           JOIN customers c ON c.id = i.customer_id
           WHERE i.workshop_id = ?
             AND i.status IN ('unpaid', 'partial', 'overdue')
             AND i.balance_paisa > 0
             AND i.due_date < ?`,
          [workshopId, todayKarachi]
        );
        itemsProcessed = overdue.length;
        for (const inv of overdue) {
          if (inv.status !== 'overdue') {
            db.run(
              `UPDATE invoices SET status = 'overdue', updated_at = datetime('now') WHERE id = ?`,
              [inv.id]
            );
          }
          const waMsg = renderWhatsAppTemplate(templates, msgLang, 'payment_reminder', {
            workshop_name: workshopName,
            customer_name: inv.customer_name,
            invoice_number: inv.invoice_number,
            balance: formatPkr(inv.balance_paisa),
            due_date: inv.due_date,
          });
          const emailRes = await sendOptionalEmail({
            to: inv.customer_email,
            subject: `Overdue Invoice ${inv.invoice_number} — ${workshopName}`,
            text: waMsg,
          });
          const created = repo.createNotificationIdempotent({
            workshopId,
            ruleKey,
            dedupeKey: `overdue-invoice:${inv.id}:${todayKarachi}`,
            severity: 'urgent',
            title: `Overdue Invoice: ${inv.invoice_number}`,
            message: `${inv.customer_name} owes ${formatPkr(inv.balance_paisa)} (due ${inv.due_date}).`,
            entityType: 'invoice',
            entityId: inv.id,
            customerId: inv.customer_id,
            whatsappUrl:
              inv.whatsapp_opt_in !== 0 ? buildWhatsAppUrl(inv.customer_phone, waMsg) : null,
            emailStatus: emailRes.status,
          });
          if (created.created) notificationsCreated += 1;
        }
      } else if (ruleKey === 'service_retention') {
        const intervals = Array.isArray(config.intervalsDays)
          ? (config.intervalsDays as number[]).sort((a, b) => a - b)
          : [30, 60, 90];

        // Latest delivered job per vehicle with no newer non-cancelled job after it
        const latestDelivered = db.all<{
          job_id: number;
          job_number: string;
          vehicle_id: number;
          customer_id: number;
          customer_name: string;
          customer_phone: string;
          customer_email: string | null;
          whatsapp_opt_in: number;
          registration_number: string;
          make: string;
          model: string;
          delivered_at: string;
        }>(
          `SELECT j.id AS job_id, j.job_number, j.vehicle_id, j.customer_id,
                  c.name AS customer_name, c.phone AS customer_phone, c.email AS customer_email,
                  c.whatsapp_opt_in, v.registration_number, v.make, v.model, j.delivered_at
           FROM job_cards j
           JOIN customers c ON c.id = j.customer_id
           JOIN vehicles v ON v.id = j.vehicle_id
           WHERE j.workshop_id = ?
             AND j.status = 'delivered'
             AND j.delivered_at IS NOT NULL
             AND NOT EXISTS (
               SELECT 1 FROM job_cards j2
               WHERE j2.vehicle_id = j.vehicle_id
                 AND j2.status != 'cancelled'
                 AND j2.created_at > j.delivered_at
             )`,
          [workshopId]
        );
        itemsProcessed = latestDelivered.length;
        for (const row of latestDelivered) {
          const daysSince = Math.floor(
            (now.getTime() - new Date(row.delivered_at).getTime()) / (24 * 3600000)
          );
          // Fire highest crossed interval milestone for this completed visit
          const crossed = intervals.filter((d) => daysSince >= d);
          if (crossed.length > 0) {
            const milestone = crossed[crossed.length - 1];
            const waMsg = renderWhatsAppTemplate(templates, msgLang, 'service_followup', {
              workshop_name: workshopName,
              customer_name: row.customer_name,
              vehicle: `${row.make} ${row.model} (${row.registration_number})`,
              days: milestone,
            });
            const emailRes = await sendOptionalEmail({
              to: row.customer_email,
              subject: `${milestone}-Day Service Follow-up (${row.registration_number}) — ${workshopName}`,
              text: waMsg,
            });
            const created = repo.createNotificationIdempotent({
              workshopId,
              ruleKey,
              dedupeKey: `retention:${row.vehicle_id}:${row.job_id}:${milestone}`,
              severity: 'info',
              title: `${milestone}-Day Retention Follow-up: ${row.registration_number}`,
              message: `${row.customer_name} last visited ${daysSince} days ago (${row.job_number}).`,
              entityType: 'vehicle',
              entityId: row.vehicle_id,
              customerId: row.customer_id,
              whatsappUrl:
                row.whatsapp_opt_in !== 0 ? buildWhatsAppUrl(row.customer_phone, waMsg) : null,
              emailStatus: emailRes.status,
            });
            if (created.created) notificationsCreated += 1;
          }
        }
      } else if (ruleKey === 'daily_business_summary') {
        const summaryHour = Number(config.summaryHour ?? 19);
        const currentHour = karachiHour(now);
        const datesToSummarize: string[] = [];

        // Startup catch-up or normal run: catch yesterday if missed, plus today if >= summaryHour or manual trigger
        const yesterday = addDaysToDateString(todayKarachi, -1);
        datesToSummarize.push(yesterday);
        if (currentHour >= summaryHour || triggerSource === 'manual') {
          datesToSummarize.push(todayKarachi);
        }

        itemsProcessed = datesToSummarize.length;
        for (const dayStr of datesToSummarize) {
          const bounds = karachiDayBoundsUtc(dayStr);
          const appts = db.get<{ cnt: number }>(
            `SELECT COUNT(*) AS cnt FROM appointments
             WHERE workshop_id = ? AND scheduled_start >= ? AND scheduled_start <= ? AND status != 'cancelled'`,
            [workshopId, bounds.startIso, bounds.endIso]
          );
          const completed = db.get<{ cnt: number }>(
            `SELECT COUNT(*) AS cnt FROM job_cards
             WHERE workshop_id = ? AND actual_completion_at >= ? AND actual_completion_at <= ?`,
            [workshopId, bounds.startIso, bounds.endIso]
          );
          const collected = db.get<{ total: number }>(
            `SELECT COALESCE(SUM(amount_paisa), 0) AS total FROM payments
             WHERE workshop_id = ? AND paid_at >= ? AND paid_at <= ?`,
            [workshopId, bounds.startIso, bounds.endIso]
          );
          const pendingApprovals = db.get<{ cnt: number }>(
            `SELECT COUNT(*) AS cnt FROM job_cards WHERE workshop_id = ? AND status = 'awaiting_approval'`,
            [workshopId]
          );

          const summaryText =
            `Daily Summary (${dayStr}): Appointments ${appts?.cnt ?? 0}, Completed Jobs ${completed?.cnt ?? 0}, Collected ${formatPkr(collected?.total ?? 0)}, Pending Approvals ${pendingApprovals?.cnt ?? 0}.`;

          const emailRes = await sendOptionalEmail({
            to: workshop?.email,
            subject: `${workshopName} Daily Summary — ${dayStr}`,
            text: summaryText,
          });
          const created = repo.createNotificationIdempotent({
            workshopId,
            ruleKey,
            dedupeKey: `daily-summary:${dayStr}`,
            severity: 'info',
            title: `Daily Business Summary (${dayStr})`,
            message: summaryText,
            entityType: 'workshop',
            entityId: workshopId,
            emailStatus: emailRes.status,
          });
          if (created.created) notificationsCreated += 1;
        }
      }

      const finishedAt = new Date().toISOString();
      repo.recordRun({
        workshopId,
        ruleKey,
        triggerSource,
        status: 'success',
        itemsProcessed,
        notificationsCreated,
        startedAt,
        finishedAt,
      });

      return {
        ruleKey,
        status: 'success',
        itemsProcessed,
        notificationsCreated,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown automation error';
      repo.recordRun({
        workshopId,
        ruleKey,
        triggerSource,
        status: 'failed',
        itemsProcessed,
        notificationsCreated,
        errorMessage,
        startedAt,
        finishedAt: new Date().toISOString(),
      });
      return {
        ruleKey,
        status: 'failed',
        itemsProcessed,
        notificationsCreated,
        errorMessage,
      };
    }
  }

  return {
    async runRule(
      workshopId: number,
      ruleKey: AutomationRuleKey,
      triggerSource: 'scheduler' | 'manual' | 'startup_catchup' = 'manual',
      now: Date = new Date()
    ): Promise<RuleExecutionSummary> {
      return executeSingleRule(workshopId, ruleKey, triggerSource, now, triggerSource === 'manual');
    },

    async runAllEnabled(
      workshopId: number,
      triggerSource: 'scheduler' | 'manual' | 'startup_catchup' = 'scheduler',
      now: Date = new Date()
    ): Promise<RuleExecutionSummary[]> {
      const rules = repo.listRules(workshopId);
      const results: RuleExecutionSummary[] = [];
      for (const rule of rules) {
        const res = await executeSingleRule(
          workshopId,
          rule.rule_key,
          triggerSource,
          now,
          false
        );
        results.push(res);
      }
      return results;
    },
  };
}
