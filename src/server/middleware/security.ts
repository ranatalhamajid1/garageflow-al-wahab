import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { getAllowedOrigins, getCookieSecure } from '../config.js';
import { generateRandomToken } from '../crypto.js';
import type { DatabaseDriver } from '../db/driver.js';
import { AppError } from '../errors.js';
import { getCookieName } from './auth.js';

export const CSRF_COOKIE_NAME = 'gf_csrf';
export const MAX_LOGO_BYTES = 256 * 1024;

export function validateStrongPassword(password: string): string | null {
  if (password.length < 10 || password.length > 128) {
    return 'Password must be between 10 and 128 characters.';
  }
  if (!/[A-Z]/.test(password)) {
    return 'Password must include at least one uppercase letter.';
  }
  if (!/[a-z]/.test(password)) {
    return 'Password must include at least one lowercase letter.';
  }
  if (!/[0-9]/.test(password)) {
    return 'Password must include at least one number.';
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return 'Password must include at least one special character (e.g. !@#$%).';
  }
  return null;
}

export const strongPasswordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters long.')
  .max(128, 'Password cannot exceed 128 characters.')
  .superRefine((val, ctx) => {
    const issue = validateStrongPassword(val);
    if (issue) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: issue,
      });
    }
  });

/**
 * Validates PNG, JPEG, or WebP data URLs using magic byte verification.
 * Strictly forbids SVG or arbitrary HTML/script payloads.
 */
export function validateLogoDataUrl(raw: string): {
  dataUrl: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  buffer: Buffer;
} {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(raw.trim());
  if (!match) {
    throw new AppError(
      400,
      'INVALID_LOGO_FORMAT',
      'Workshop logo must be a PNG, JPEG, or WebP image (SVG is not allowed).'
    );
  }

  const declaredMime = match[1].toLowerCase() as 'image/png' | 'image/jpeg' | 'image/webp';
  const base64Body = match[2].replace(/\s+/g, '');
  const buffer = Buffer.from(base64Body, 'base64');

  if (buffer.length === 0 || buffer.length > MAX_LOGO_BYTES) {
    throw new AppError(
      400,
      'INVALID_LOGO_SIZE',
      'Workshop logo image must be 256 KB or smaller.'
    );
  }

  const isPng =
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a;

  const isJpeg =
    buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;

  const isWebp =
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  const matchesDeclared =
    (declaredMime === 'image/png' && isPng) ||
    (declaredMime === 'image/jpeg' && isJpeg) ||
    (declaredMime === 'image/webp' && isWebp);

  if (!matchesDeclared) {
    throw new AppError(
      400,
      'INVALID_LOGO_BYTES',
      'Uploaded file header does not match PNG, JPEG, or WebP image bytes.'
    );
  }

  return {
    dataUrl: `data:${declaredMime};base64,${buffer.toString('base64')}`,
    mimeType: declaredMime,
    buffer,
  };
}

export function issueCsrfCookie(res: Response, existingToken?: string): string {
  const token = existingToken && existingToken.length >= 16 ? existingToken : generateRandomToken(24);
  res.cookie(CSRF_COOKIE_NAME, token, {
    httpOnly: false,
    sameSite: 'lax',
    secure: getCookieSecure(),
    path: '/',
  });
  return token;
}

function tokensEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length || bufA.length === 0) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function isOriginAllowed(origin: string, req: Request): boolean {
  const host = req.get('host');
  if (host) {
    try {
      const parsed = new URL(origin);
      if (parsed.host === host) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return getAllowedOrigins().includes(origin);
}

export function createCorsMiddleware() {
  return (req: Request, res: Response, next: NextFunction) => {
    const origin = req.get('origin');
    if (origin && isOriginAllowed(origin, req)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
      res.setHeader('Vary', 'Origin');
    } else if (origin) {
      res.setHeader('Vary', 'Origin');
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  };
}

export function createCsrfMiddleware() {
  return (req: Request, res: Response, next: NextFunction) => {
    const method = req.method.toUpperCase();
    const existingCookieToken = req.cookies?.[CSRF_COOKIE_NAME] as string | undefined;

    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
      if (!existingCookieToken) {
        issueCsrfCookie(res);
      }
      next();
      return;
    }

    // Only enforce CSRF token on cookie-authenticated endpoints (skip public & initial setup/login)
    const pathUrl = req.originalUrl || req.url;
    if (
      pathUrl.startsWith('/api/auth/login') ||
      pathUrl.startsWith('/api/public/') ||
      pathUrl.startsWith('/api/setup/')
    ) {
      next();
      return;
    }

    const sessionCookie = req.cookies?.[getCookieName()] as string | undefined;
    if (!sessionCookie) {
      next();
      return;
    }

    const origin = req.get('origin');
    if (origin && !isOriginAllowed(origin, req)) {
      next(
        new AppError(
          403,
          'CSRF_ORIGIN_MISMATCH',
          'Cross-origin state-changing request rejected.'
        )
      );
      return;
    }

    const headerToken = req.get('x-csrf-token');
    if (!existingCookieToken || !headerToken || !tokensEqual(existingCookieToken, headerToken)) {
      next(
        new AppError(
          403,
          'CSRF_INVALID',
          'Missing or invalid CSRF token. Please refresh the page and try again.'
        )
      );
      return;
    }

    next();
  };
}

export function createMaintenanceMiddleware(db: DatabaseDriver) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!db.isWriteLocked()) {
      next();
      return;
    }
    const pathUrl = req.originalUrl || req.url;
    if (pathUrl.startsWith('/api/health') || pathUrl.startsWith('/api/ready')) {
      next();
      return;
    }
    next(
      new AppError(
        503,
        'MAINTENANCE_IN_PROGRESS',
        'Database maintenance / restoration is currently in progress. Please wait a moment.'
      )
    );
  };
}
