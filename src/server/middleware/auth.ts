import type { NextFunction, Request, Response } from 'express';
import type { AuthUser, UserRole } from '../../shared/types.js';
import type { DatabaseDriver } from '../db/driver.js';
import { AppError } from '../errors.js';
import { createAuthRepo } from '../repositories/authRepo.js';

declare global {
  namespace Express {
    interface Request {
      auth?: {
        user: AuthUser;
        sessionId: string;
        rawToken: string;
      };
    }
  }
}

export function getCookieName(): string {
  return process.env.SESSION_COOKIE_NAME || 'gf_session';
}

export function attachSession(db: DatabaseDriver) {
  const authRepo = createAuthRepo(db);

  return (req: Request, _res: Response, next: NextFunction) => {
    const cookieName = getCookieName();
    const rawToken = req.cookies?.[cookieName] as string | undefined;
    if (rawToken) {
      const validated = authRepo.validateSession(rawToken);
      if (validated) {
        req.auth = {
          user: validated.user,
          sessionId: validated.sessionId,
          rawToken,
        };
      }
    }
    next();
  };
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.auth?.user) {
    return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required.'));
  }
  next();
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth?.user) {
      return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required.'));
    }
    if (!roles.includes(req.auth.user.role)) {
      return next(
        new AppError(
          403,
          'FORBIDDEN',
          `Role "${req.auth.user.role}" does not have permission for this action.`
        )
      );
    }
    next();
  };
}
