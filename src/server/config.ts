import path from 'node:path';

export function isProduction(): boolean {
  return process.env.NODE_ENV === 'production';
}

/**
 * A public preview. Every visitor who changes something works in a private copy of the sample
 * records, and the real database is never opened. See demo/hostedDemo.ts.
 */
export function isHostedDemo(): boolean {
  return process.env.HOSTED_DEMO === 'true';
}

export function isDemoModeAllowed(): boolean {
  if (isHostedDemo()) {
    return true;
  }
  if (isProduction()) {
    return false;
  }
  return process.env.ALLOW_DEMO_MODE !== 'false';
}

export function getCookieSecure(): boolean {
  if (process.env.COOKIE_SECURE === 'true') {
    return true;
  }
  if (process.env.COOKIE_SECURE === 'false') {
    return false;
  }
  return isProduction();
}

export function getDatabasePath(): string {
  return process.env.DATABASE_PATH || './data/garageflow.db';
}

export function getBackupDir(): string {
  if (process.env.BACKUP_DIR && process.env.BACKUP_DIR.trim()) {
    return path.resolve(process.env.BACKUP_DIR.trim());
  }
  const dbPath = getDatabasePath();
  if (dbPath === ':memory:') {
    return path.resolve('./data/backups');
  }
  return path.join(path.dirname(path.resolve(dbPath)), 'backups');
}

export function getTimezone(): string {
  return process.env.TIMEZONE || 'Asia/Karachi';
}

export function getSessionTtlHours(): number {
  const parsed = Number.parseInt(process.env.SESSION_TTL_HOURS || '168', 10);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 24 * 90) {
    return 168;
  }
  return parsed;
}

export function getAutomationIntervalMs(): number {
  const parsed = Number.parseInt(process.env.AUTOMATION_INTERVAL_MS || '300000', 10);
  if (!Number.isFinite(parsed) || parsed < 15000) {
    return 300000;
  }
  return parsed;
}

export function getBackupCheckIntervalMs(): number {
  const parsed = Number.parseInt(process.env.BACKUP_CHECK_INTERVAL_MS || '900000', 10);
  if (!Number.isFinite(parsed) || parsed < 60000) {
    return 900000;
  }
  return parsed;
}

export function getAllowedOrigins(): string[] {
  const origins = new Set<string>();
  const raw = process.env.ALLOWED_ORIGINS || '';
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    try {
      origins.add(new URL(trimmed).origin);
    } catch {
      // Ignore malformed origin entries
    }
  }
  if (process.env.APP_URL) {
    try {
      origins.add(new URL(process.env.APP_URL).origin);
    } catch {
      // Ignore malformed APP_URL
    }
  }
  return Array.from(origins);
}
