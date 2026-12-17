import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { isProduction } from './config.js';

const SENSITIVE_KEY_PATTERN = /password|secret|token|cookie|authorization|smtp_pass|csrf|hash/i;

function redactValue(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    if (value.length > 40 && /^(Bearer\s+|scrypt\$)/i.test(value)) {
      return '[REDACTED]';
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => redactValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactValue(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export function sanitizeLogPath(rawUrl: string): string {
  const pathOnly = rawUrl.split('?')[0] || '/';
  return pathOnly.replace(/\/api\/public\/estimates\/[^/]+/i, '/api/public/estimates/[redacted]');
}

function writeLog(level: 'info' | 'warn' | 'error', message: string, meta?: Record<string, unknown>) {
  const safeMeta = meta ? (redactValue(meta) as Record<string, unknown>) : undefined;
  const payload = {
    ts: new Date().toISOString(),
    level,
    msg: message,
    ...(safeMeta && Object.keys(safeMeta).length > 0 ? { meta: safeMeta } : {}),
  };

  if (isProduction()) {
    const line = JSON.stringify(payload);
    if (level === 'error') {
      console.error(line);
    } else if (level === 'warn') {
      console.warn(line);
    } else {
      console.log(line);
    }
    return;
  }

  const metaSuffix =
    safeMeta && Object.keys(safeMeta).length > 0 ? ` ${JSON.stringify(safeMeta)}` : '';
  const line = `[${payload.level.toUpperCase()}] ${payload.msg}${metaSuffix}`;
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export const logger = {
  info(message: string, meta?: Record<string, unknown>) {
    writeLog('info', message, meta);
  },
  warn(message: string, meta?: Record<string, unknown>) {
    writeLog('warn', message, meta);
  },
  error(message: string, meta?: Record<string, unknown>) {
    writeLog('error', message, meta);
  },
};

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
    }
  }
}

export function requestLoggerMiddleware() {
  return (req: Request, res: Response, next: NextFunction) => {
    const reqId = crypto.randomUUID();
    req.requestId = reqId;
    res.setHeader('X-Request-Id', reqId);
    const start = Date.now();

    res.on('finish', () => {
      if (process.env.NODE_ENV === 'test' && res.statusCode < 500) {
        return;
      }
      const durationMs = Date.now() - start;
      const meta: Record<string, unknown> = {
        requestId: reqId,
        method: req.method,
        path: sanitizeLogPath(req.originalUrl || req.url),
        status: res.statusCode,
        durationMs,
      };
      if (res.statusCode >= 500) {
        logger.error('http_request', meta);
      } else {
        logger.info('http_request', meta);
      }
    });

    next();
  };
}
