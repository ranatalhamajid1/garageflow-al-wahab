import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { getCookieSecure, getSessionTtlHours } from '../config.js';
import type { DatabaseDriver } from '../db/driver.js';
import { AppError } from '../errors.js';
import { getCookieName, requireAuth } from '../middleware/auth.js';
import { CSRF_COOKIE_NAME, issueCsrfCookie, strongPasswordSchema } from '../middleware/security.js';
import { parseBody } from '../middleware/validate.js';
import { createAuditRepo } from '../repositories/auditRepo.js';
import { createAuthRepo } from '../repositories/authRepo.js';
import { createWorkshopRepo } from '../repositories/workshopRepo.js';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(128),
});

const changePasswordSchema = z.object({
  current_password: z.string().min(1).max(128),
  new_password: strongPasswordSchema,
});

export function createAuthRoutes(db: DatabaseDriver, loginRateLimiter: RequestHandler) {
  const router = Router();
  const authRepo = createAuthRepo(db);
  const auditRepo = createAuditRepo(db);
  const workshopRepo = createWorkshopRepo(db);

  router.get('/csrf', (req, res) => {
    const existing = req.cookies?.[CSRF_COOKIE_NAME] as string | undefined;
    const csrfToken = issueCsrfCookie(res, existing);
    res.json({ csrfToken });
  });

  router.post('/login', loginRateLimiter, (req, res) => {
    const { email, password } = parseBody(loginSchema, req.body);
    const user = authRepo.authenticate(email, password);
    if (!user) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    // Revoke any pre-existing session cookie on fresh login to prevent session fixation
    if (req.auth?.rawToken) {
      authRepo.revokeSessionByToken(req.auth.rawToken);
    }

    const ttlHours = getSessionTtlHours();
    const session = authRepo.createSession(user.id, ttlHours, {
      userAgent: req.get('user-agent') ?? null,
      ipAddress: req.ip ?? null,
    });

    res.cookie(getCookieName(), session.rawToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: getCookieSecure(),
      expires: new Date(session.expiresAt),
      path: '/',
    });
    const csrfToken = issueCsrfCookie(res);

    auditRepo.log({
      workshopId: user.workshopId,
      userId: user.id,
      actorName: user.name,
      action: 'auth.login',
      entityType: 'session',
      details: { role: user.role },
    });

    const workshop = workshopRepo.getWorkshop(user.workshopId);
    res.json({ user, workshop, csrfToken });
  });

  router.post('/logout', (req, res) => {
    if (req.auth?.rawToken) {
      authRepo.revokeSessionByToken(req.auth.rawToken);
      auditRepo.log({
        workshopId: req.auth.user.workshopId,
        userId: req.auth.user.id,
        actorName: req.auth.user.name,
        action: 'auth.logout',
        entityType: 'session',
      });
    }
    res.clearCookie(getCookieName(), {
      httpOnly: true,
      sameSite: 'lax',
      secure: getCookieSecure(),
      path: '/',
    });
    res.json({ ok: true });
  });

  router.post('/logout-all', requireAuth, (req, res) => {
    const revokedCount = authRepo.revokeOtherUserSessions(req.auth!.user.id, req.auth!.sessionId);
    auditRepo.log({
      workshopId: req.auth!.user.workshopId,
      userId: req.auth!.user.id,
      actorName: req.auth!.user.name,
      action: 'auth.logout_other_sessions',
      entityType: 'session',
      details: { revokedCount },
    });
    res.json({ ok: true, revokedCount });
  });

  router.post('/change-password', requireAuth, (req, res) => {
    const body = parseBody(changePasswordSchema, req.body);
    authRepo.changePassword(
      req.auth!.user.id,
      body.current_password,
      body.new_password,
      req.auth!.sessionId
    );
    auditRepo.log({
      workshopId: req.auth!.user.workshopId,
      userId: req.auth!.user.id,
      actorName: req.auth!.user.name,
      action: 'auth.password_changed',
      entityType: 'user',
      entityId: req.auth!.user.id,
    });
    res.json({ ok: true, message: 'Password updated and other sessions signed out.' });
  });

  router.get('/me', requireAuth, (req, res) => {
    const user = req.auth!.user;
    const workshop = workshopRepo.getWorkshop(user.workshopId);
    const existingCsrf = req.cookies?.[CSRF_COOKIE_NAME] as string | undefined;
    const csrfToken = issueCsrfCookie(res, existingCsrf);
    res.json({ user, workshop, csrfToken });
  });

  return router;
}
