import type { AutomationRuleKey } from '../../shared/types.js';
import type { DatabaseDriver } from '../db/driver.js';
import { AppError } from '../errors.js';

export interface AutomationRuleRow {
  id: number;
  workshop_id: number;
  rule_key: AutomationRuleKey;
  name: string;
  description: string;
  is_enabled: number;
  config_json: string;
  last_run_at: string | null;
  last_status: string | null;
  updated_at: string;
}

export interface AutomationRunRow {
  id: number;
  workshop_id: number;
  rule_key: string;
  trigger_source: 'scheduler' | 'manual' | 'startup_catchup';
  status: 'success' | 'failed';
  items_processed: number;
  notifications_created: number;
  error_message: string | null;
  started_at: string;
  finished_at: string;
}

export interface NotificationRow {
  id: number;
  workshop_id: number;
  rule_key: string;
  dedupe_key: string;
  severity: 'info' | 'warning' | 'urgent';
  title: string;
  message: string;
  entity_type: string | null;
  entity_id: number | null;
  customer_id: number | null;
  whatsapp_url: string | null;
  email_status: string;
  is_read: number;
  read_at: string | null;
  created_at: string;
}

export function createAutomationRepo(db: DatabaseDriver) {
  return {
    listRules(workshopId: number): AutomationRuleRow[] {
      return db.all<AutomationRuleRow>(
        'SELECT * FROM automation_rules WHERE workshop_id = ? ORDER BY id ASC',
        [workshopId]
      );
    },

    getRule(workshopId: number, ruleKey: AutomationRuleKey): AutomationRuleRow {
      const row = db.get<AutomationRuleRow>(
        'SELECT * FROM automation_rules WHERE workshop_id = ? AND rule_key = ?',
        [workshopId, ruleKey]
      );
      if (!row) {
        throw new AppError(404, 'RULE_NOT_FOUND', `Automation rule "${ruleKey}" not found.`);
      }
      return row;
    },

    updateRule(
      workshopId: number,
      ruleKey: AutomationRuleKey,
      input: Partial<{ is_enabled: boolean; config: Record<string, unknown> }>
    ): AutomationRuleRow {
      const existing = this.getRule(workshopId, ruleKey);
      const currentConfig = JSON.parse(existing.config_json) as Record<string, unknown>;
      const mergedConfig = input.config ? { ...currentConfig, ...input.config } : currentConfig;

      db.run(
        `UPDATE automation_rules
         SET is_enabled = ?, config_json = ?, updated_at = datetime('now')
         WHERE workshop_id = ? AND rule_key = ?`,
        [
          input.is_enabled === undefined ? existing.is_enabled : input.is_enabled ? 1 : 0,
          JSON.stringify(mergedConfig),
          workshopId,
          ruleKey,
        ]
      );
      return this.getRule(workshopId, ruleKey);
    },

    recordRun(input: {
      workshopId: number;
      ruleKey: string;
      triggerSource: 'scheduler' | 'manual' | 'startup_catchup';
      status: 'success' | 'failed';
      itemsProcessed: number;
      notificationsCreated: number;
      errorMessage?: string | null;
      startedAt: string;
      finishedAt: string;
    }): void {
      db.run(
        `INSERT INTO automation_runs (
          workshop_id, rule_key, trigger_source, status, items_processed,
          notifications_created, error_message, started_at, finished_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          input.workshopId,
          input.ruleKey,
          input.triggerSource,
          input.status,
          input.itemsProcessed,
          input.notificationsCreated,
          input.errorMessage ?? null,
          input.startedAt,
          input.finishedAt,
        ]
      );

      db.run(
        `UPDATE automation_rules
         SET last_run_at = ?, last_status = ?, updated_at = datetime('now')
         WHERE workshop_id = ? AND rule_key = ?`,
        [input.finishedAt, input.status, input.workshopId, input.ruleKey]
      );
    },

    listRuns(workshopId: number, limit = 50): AutomationRunRow[] {
      return db.all<AutomationRunRow>(
        `SELECT * FROM automation_runs
         WHERE workshop_id = ?
         ORDER BY started_at DESC, id DESC
         LIMIT ?`,
        [workshopId, limit]
      );
    },

    createNotificationIdempotent(input: {
      workshopId: number;
      ruleKey: AutomationRuleKey;
      dedupeKey: string;
      severity: 'info' | 'warning' | 'urgent';
      title: string;
      message: string;
      entityType?: string | null;
      entityId?: number | null;
      customerId?: number | null;
      whatsappUrl?: string | null;
      emailStatus?: string;
    }): { created: boolean; id: number | null } {
      const res = db.run(
        `INSERT OR IGNORE INTO notifications (
          workshop_id, rule_key, dedupe_key, severity, title, message,
          entity_type, entity_id, customer_id, whatsapp_url, email_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          input.workshopId,
          input.ruleKey,
          input.dedupeKey,
          input.severity,
          input.title,
          input.message,
          input.entityType ?? null,
          input.entityId ?? null,
          input.customerId ?? null,
          input.whatsappUrl ?? null,
          input.emailStatus ?? 'not_requested',
        ]
      );
      const changes = Number(res.changes);
      return {
        created: changes > 0,
        id: changes > 0 ? Number(res.lastInsertRowid) : null,
      };
    },

    listNotifications(
      workshopId: number,
      opts?: { unreadOnly?: boolean; ruleKey?: string; limit?: number }
    ): { items: NotificationRow[]; unreadCount: number } {
      const limit = Math.min(200, Math.max(1, opts?.limit ?? 60));
      const conditions = ['workshop_id = ?'];
      const params: (string | number)[] = [workshopId];

      if (opts?.unreadOnly) {
        conditions.push('is_read = 0');
      }
      if (opts?.ruleKey) {
        conditions.push('rule_key = ?');
        params.push(opts.ruleKey);
      }

      const items = db.all<NotificationRow>(
        `SELECT * FROM notifications
         WHERE ${conditions.join(' AND ')}
         ORDER BY is_read ASC, created_at DESC, id DESC
         LIMIT ?`,
        [...params, limit]
      );
      const unreadRow = db.get<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM notifications WHERE workshop_id = ? AND is_read = 0',
        [workshopId]
      );
      return { items, unreadCount: unreadRow?.cnt ?? 0 };
    },

    markRead(workshopId: number, notificationId: number): void {
      db.run(
        `UPDATE notifications
         SET is_read = 1, read_at = COALESCE(read_at, datetime('now'))
         WHERE id = ? AND workshop_id = ?`,
        [notificationId, workshopId]
      );
    },

    markAllRead(workshopId: number): void {
      db.run(
        `UPDATE notifications
         SET is_read = 1, read_at = COALESCE(read_at, datetime('now'))
         WHERE workshop_id = ? AND is_read = 0`,
        [workshopId]
      );
    },
  };
}
