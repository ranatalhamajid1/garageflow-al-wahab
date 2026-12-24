import type { AuthUser, UserRole } from '../../shared/types.js';
import { isDemoModeAllowed } from '../config.js';
import { generateRandomToken, hashPassword, hashToken, verifyPassword } from '../crypto.js';
import type { DatabaseDriver } from '../db/driver.js';
import { AppError } from '../errors.js';

interface UserRow {
  id: number;
  workshop_id: number;
  name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  password_hash: string;
  is_active: number;
  is_demo: number;
}

interface SessionLookupRow {
  session_id: string;
  expires_at: string;
  revoked_at: string | null;
  user_id: number;
  workshop_id: number;
  name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  is_active: number;
  is_demo: number;
}

function mapAuthUser(row: {
  id?: number;
  user_id?: number;
  workshop_id: number;
  name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  is_active: number;
}): AuthUser {
  return {
    id: row.user_id ?? row.id ?? 0,
    workshopId: row.workshop_id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    isActive: row.is_active === 1,
  };
}

export function createAuthRepo(db: DatabaseDriver) {
  return {
    authenticate(email: string, password: string): AuthUser | null {
      const normalized = email.trim().toLowerCase();
      const user = db.get<UserRow>(
        `SELECT u.id, u.workshop_id, u.name, u.email, u.phone, u.role, u.password_hash, u.is_active,
                w.is_demo
         FROM users u
         JOIN workshops w ON w.id = u.workshop_id
         WHERE lower(u.email) = ?`,
        [normalized]
      );
      if (!user || user.is_active !== 1) {
        return null;
      }
      if (!isDemoModeAllowed() && user.is_demo === 1) {
        return null;
      }
      if (!verifyPassword(password, user.password_hash)) {
        return null;
      }
      return mapAuthUser(user);
    },

    createSession(
      userId: number,
      ttlHours: number,
      meta?: { userAgent?: string | null; ipAddress?: string | null }
    ): { rawToken: string; sessionId: string; expiresAt: string } {
      const sessionId = generateRandomToken(18);
      const rawToken = generateRandomToken(32);
      const tokenHash = hashToken(rawToken);
      const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000).toISOString();

      db.run(
        `INSERT INTO sessions (id, user_id, token_hash, expires_at, user_agent, ip_address)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          sessionId,
          userId,
          tokenHash,
          expiresAt,
          meta?.userAgent ?? null,
          meta?.ipAddress ?? null,
        ]
      );

      return { rawToken, sessionId, expiresAt };
    },

    validateSession(rawToken: string): { sessionId: string; user: AuthUser } | null {
      if (!rawToken) {
        return null;
      }
      const tokenHash = hashToken(rawToken);
      const row = db.get<SessionLookupRow>(
        `SELECT s.id AS session_id, s.expires_at, s.revoked_at,
                u.id AS user_id, u.workshop_id, u.name, u.email, u.phone, u.role, u.is_active,
                w.is_demo
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         JOIN workshops w ON w.id = u.workshop_id
         WHERE s.token_hash = ?`,
        [tokenHash]
      );
      if (!row || row.revoked_at !== null || row.is_active !== 1) {
        return null;
      }
      if (!isDemoModeAllowed() && row.is_demo === 1) {
        return null;
      }
      if (new Date(row.expires_at).getTime() <= Date.now()) {
        return null;
      }
      db.run(`UPDATE sessions SET last_seen_at = datetime('now') WHERE id = ?`, [row.session_id]);
      return {
        sessionId: row.session_id,
        user: mapAuthUser(row),
      };
    },

    changePassword(
      userId: number,
      currentPassword: string,
      newPassword: string,
      keepSessionId?: string
    ): void {
      const user = db.get<{ id: number; password_hash: string }>(
        'SELECT id, password_hash FROM users WHERE id = ?',
        [userId]
      );
      if (!user || !verifyPassword(currentPassword, user.password_hash)) {
        throw new AppError(401, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect.');
      }
      if (currentPassword === newPassword) {
        throw new AppError(
          400,
          'PASSWORD_REUSE',
          'New password must be different from your current password.'
        );
      }

      db.transaction(() => {
        db.run(
          `UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`,
          [hashPassword(newPassword), userId]
        );
        if (keepSessionId) {
          db.run(
            `UPDATE sessions
             SET revoked_at = COALESCE(revoked_at, datetime('now'))
             WHERE user_id = ? AND id != ?`,
            [userId, keepSessionId]
          );
        } else {
          db.run(
            `UPDATE sessions
             SET revoked_at = COALESCE(revoked_at, datetime('now'))
             WHERE user_id = ?`,
            [userId]
          );
        }
      });
    },

    revokeSessionByToken(rawToken: string): void {
      if (!rawToken) {
        return;
      }
      const tokenHash = hashToken(rawToken);
      db.run(
        `UPDATE sessions
         SET revoked_at = COALESCE(revoked_at, datetime('now'))
         WHERE token_hash = ?`,
        [tokenHash]
      );
    },

    revokeUserSessions(userId: number): void {
      db.run(
        `UPDATE sessions
         SET revoked_at = COALESCE(revoked_at, datetime('now'))
         WHERE user_id = ?`,
        [userId]
      );
    },

    revokeOtherUserSessions(userId: number, keepSessionId: string): number {
      const res = db.run(
        `UPDATE sessions
         SET revoked_at = COALESCE(revoked_at, datetime('now'))
         WHERE user_id = ? AND id != ? AND revoked_at IS NULL`,
        [userId, keepSessionId]
      );
      return Number(res.changes);
    },

    purgeExpiredSessions(): number {
      const result = db.run(
        `DELETE FROM sessions
         WHERE revoked_at IS NOT NULL OR expires_at < ?`,
        [new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()]
      );
      return Number(result.changes);
    },
  };
}
