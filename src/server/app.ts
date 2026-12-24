import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import { rateLimit as createRateLimit, type Options as RateLimitOptions } from 'express-rate-limit';
import helmet from 'helmet';
import type { BackupServiceOptions } from './backup/backupService.js';
import type { DatabaseDriver } from './db/driver.js';
import { getMigrationStatus } from './db/migrator.js';
import { isAppError } from './errors.js';
import { logger, requestLoggerMiddleware } from './logger.js';
import { attachSession } from './middleware/auth.js';
import {
  createCorsMiddleware,
  createCsrfMiddleware,
  createMaintenanceMiddleware,
} from './middleware/security.js';
import {
  createDashboardRoutes,
  createSettingsRoutes,
  createTeamRoutes,
} from './routes/adminRoutes.js';
import { createAppointmentRoutes } from './routes/appointmentRoutes.js';
import { createAuthRoutes } from './routes/authRoutes.js';
import { createAutomationRoutes } from './routes/automationRoutes.js';
import { createBackupRoutes } from './routes/backupRoutes.js';
import { createCustomerRoutes } from './routes/customerRoutes.js';
import { createImportRoutes } from './routes/importRoutes.js';
import { createInventoryRoutes } from './routes/inventoryRoutes.js';
import { createInvoiceRoutes } from './routes/invoiceRoutes.js';
import { createEstimateRoutes, createJobCardRoutes } from './routes/jobCardRoutes.js';
import { createPilotRoutes } from './routes/pilotRoutes.js';
import { createPublicRoutes } from './routes/publicRoutes.js';
import { createReportRoutes } from './routes/reportRoutes.js';
import { createServiceRoutes } from './routes/serviceRoutes.js';
import { createSetupRoutes } from './routes/setupRoutes.js';
import { createVehicleRoutes } from './routes/vehicleRoutes.js';

export interface CreateAppOptions {
  loginRateLimitMax?: number;
  publicRateLimitMax?: number;
  publicBookingRateLimitMax?: number;
  setupRateLimitMax?: number;
  apiRateLimitMax?: number;
  staticClientDir?: string;
  backupOptions?: BackupServiceOptions;
  /** The hosted preview counts requests itself, across all visitors' copies. */
  skipRateLimits?: boolean;
}

export function createApp(db: DatabaseDriver, options: CreateAppOptions = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          fontSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
        },
      },
      referrerPolicy: { policy: 'no-referrer' },
      crossOriginEmbedderPolicy: false,
    })
  );

  app.use(requestLoggerMiddleware());
  app.use(createCorsMiddleware());
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(createMaintenanceMiddleware(db));
  app.use(createCsrfMiddleware());
  app.use(attachSession(db));

  const rateLimit = (limits: Partial<RateLimitOptions>): RequestHandler =>
    options.skipRateLimits ? (_req, _res, next) => next() : createRateLimit(limits);

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: options.loginRateLimitMax ?? 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      code: 'RATE_LIMITED',
      message: 'Too many login attempts. Please wait a few minutes before trying again.',
    },
  });

  const publicLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: options.publicRateLimitMax ?? 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      code: 'RATE_LIMITED',
      message: 'Too many requests from this address. Please try again shortly.',
    },
  });

  const publicBookingLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: options.publicBookingRateLimitMax ?? 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      code: 'RATE_LIMITED',
      message: 'Too many booking requests from this address. Please try again shortly.',
    },
  });

  const setupLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: options.setupRateLimitMax ?? 15,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      code: 'RATE_LIMITED',
      message: 'Too many onboarding attempts. Please try again shortly.',
    },
  });

  const apiLimiter = rateLimit({
    windowMs: 1 * 60 * 1000,
    max: options.apiRateLimitMax ?? 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      code: 'RATE_LIMITED',
      message: 'API rate limit exceeded. Please slow down.',
    },
  });

  app.use('/api', apiLimiter);

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'garageflow',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/ready', (_req, res) => {
    try {
      db.get('SELECT 1 AS ok');
      const migrationStatus = getMigrationStatus(db);
      const integrity = db.checkIntegrity();

      if (!migrationStatus.isReady || !integrity.ok || db.isWriteLocked()) {
        res.status(503).json({
          status: 'not_ready',
          database: integrity.ok ? 'ok' : 'degraded',
          schemaVersion: migrationStatus.latestVersion,
          migrationsPending: migrationStatus.pending.length,
        });
        return;
      }

      res.json({
        status: 'ready',
        database: 'ok',
        schemaVersion: migrationStatus.latestVersion,
        migrationsPending: 0,
      });
    } catch {
      res.status(503).json({
        status: 'not_ready',
        database: 'unavailable',
      });
    }
  });

  app.use('/api/setup', createSetupRoutes(db, setupLimiter));
  app.use('/api/auth', createAuthRoutes(db, loginLimiter));
  app.use('/api/public', createPublicRoutes(db, publicLimiter, publicBookingLimiter));
  app.use('/api/dashboard', createDashboardRoutes(db));
  app.use('/api/customers', createCustomerRoutes(db));
  app.use('/api/vehicles', createVehicleRoutes(db));
  app.use('/api/services', createServiceRoutes(db));
  app.use('/api/appointments', createAppointmentRoutes(db));
  app.use('/api/job-cards', createJobCardRoutes(db));
  app.use('/api/estimates', createEstimateRoutes(db));
  app.use('/api/inventory', createInventoryRoutes(db));
  app.use('/api/invoices', createInvoiceRoutes(db));
  app.use('/api/automations', createAutomationRoutes(db));
  app.use('/api/reports', createReportRoutes(db));
  app.use('/api/team', createTeamRoutes(db));
  app.use('/api/settings', createSettingsRoutes(db));
  app.use('/api/backups', createBackupRoutes(db, options.backupOptions));
  app.use('/api/imports', createImportRoutes(db));
  app.use('/api/pilot', createPilotRoutes(db, options.backupOptions));

  // Unmatched API endpoints return structured 404 JSON
  app.use('/api', (_req, res) => {
    res.status(404).json({ code: 'NOT_FOUND', message: 'API route not found.' });
  });

  // In production, serve built Vite SPA if present
  const clientDir = options.staticClientDir ?? path.resolve(process.cwd(), 'dist', 'client');
  if (fs.existsSync(clientDir) && fs.existsSync(path.join(clientDir, 'index.html'))) {
    app.use('/assets', express.static(path.join(clientDir, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
    app.use(express.static(clientDir));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDir, 'index.html'));
    });
  }

  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (isAppError(err)) {
      res.status(err.status).json({
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      });
      return;
    }

    if (err instanceof SyntaxError && 'status' in err) {
      res.status(400).json({ code: 'INVALID_JSON', message: 'Malformed JSON body.' });
      return;
    }

    logger.error('unhandled_server_error', {
      requestId: req.requestId,
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    res.status(500).json({
      code: 'INTERNAL_ERROR',
      message: 'An unexpected server error occurred.',
    });
  });

  return app;
}
