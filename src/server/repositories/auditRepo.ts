import type { DatabaseDriver } from '../db/driver.js';

export interface AuditLogInput {
  workshopId: number;
  userId?: number | null;
  actorName: string;
  action: string;
  entityType: string;
  entityId?: number | null;
  details?: unknown;
}

export interface AuditLogRow {
  id: number;
  workshop_id: number;
  user_id: number | null;
  actor_name: string;
  action: string;
  entity_type: string;
  entity_id: number | null;
  details_json: string | null;
  created_at: string;
}

export function createAuditRepo(db: DatabaseDriver) {
  return {
    log(input: AuditLogInput): void {
      db.run(
        `INSERT INTO audit_logs (
          workshop_id, user_id, actor_name, action, entity_type, entity_id, details_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          input.workshopId,
          input.userId ?? null,
          input.actorName,
          input.action,
          input.entityType,
          input.entityId ?? null,
          input.details === undefined ? null : JSON.stringify(input.details),
        ]
      );
    },

    list(workshopId: number, limit = 50): AuditLogRow[] {
      return db.all<AuditLogRow>(
        `SELECT * FROM audit_logs
         WHERE workshop_id = ?
         ORDER BY created_at DESC, id DESC
         LIMIT ?`,
        [workshopId, limit]
      );
    },
  };
}
