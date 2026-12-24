import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express, { type Express, type Request, type Response } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { createApp } from '../app.js';
import { getCookieSecure } from '../config.js';
import { NodeSqliteDriver } from '../db/driver.js';
import { runMigrations } from '../db/migrator.js';
import { seedDemoDatabase } from '../db/seed.js';
import { karachiDateString } from '../../shared/time.js';

/**
 * The public preview.
 *
 * - Reading without having changed anything uses one shared copy of the sample records. It refuses writes.
 * - The first change a visitor makes creates a private database for that visitor, found by a random cookie.
 *   Nobody else can see names or phone numbers typed there.
 * - Private copies live in a temporary folder and are deleted when idle, when there are too many, and on exit.
 * - The owner set-up is closed, and the real database path is never read.
 */
export const DEMO_COOKIE = 'gf_preview';
const ID = /^[a-f0-9]{48}$/;
const IDLE_MS = 45 * 60 * 1000;
const MAX_DB_PAGES = 2500;

interface Copy { app: Express; db: NodeSqliteDriver; file: string; used: number }
export interface HostedDemoOptions { maxCopies?: number; staticClientDir?: string; writesPerMinute?: number; newCopiesPerHour?: number; loginsPer15Min?: number }

/** Render sits behind Cloudflare, which sets this header itself and overwrites any value a visitor sends. */
const visitorKey = (req: Request) => ipKeyGenerator(req.get('cf-connecting-ip') || req.ip || 'unknown');

export async function createHostedDemo(options: HostedDemoOptions = {}) {
  const maxCopies = options.maxCopies ?? 30;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'garageflow-preview-'));
  const copies = new Map<string, Copy>();
  const appOptions = (name: string) => ({ skipRateLimits: true, staticClientDir: options.staticClientDir, backupOptions: { backupDir: path.join(dir, `${name}-backups`) } });

  // Sample dates are relative to today, so the shared copy is made again when the day changes.
  let shared: { app: Express; db: NodeSqliteDriver; template: string; day: string };
  let refreshing: Promise<void> | null = null;
  const makeShared = async () => {
    const day = karachiDateString(new Date());
    const template = path.join(dir, `template-${day}-${crypto.randomBytes(4).toString('hex')}.db`);
    const seed = new NodeSqliteDriver(template);
    runMigrations(seed);
    await seedDemoDatabase(seed);
    seed.checkpointAndClose();
    const file = `${template}.shared`;
    fs.copyFileSync(template, file);
    const db = new NodeSqliteDriver(file);
    const old = shared;
    shared = { app: createApp(db, appOptions('shared')), db, template, day };
    if (old) { old.db.close(); remove(old.template); remove(`${old.template}.shared`); }
  };
  const remove = (file: string) => { for (const end of ['', '-wal', '-shm']) fs.rmSync(file + end, { force: true }); };
  await makeShared();

  const drop = (id: string) => {
    const copy = copies.get(id);
    if (!copy) return;
    copies.delete(id);
    copy.db.close();
    remove(copy.file);
    fs.rmSync(path.join(dir, `${id}-backups`), { recursive: true, force: true });
  };
  const sweep = setInterval(() => { for (const [id, c] of copies) if (Date.now() - c.used > IDLE_MS) drop(id); }, 60_000);
  sweep.unref();

  const open = (id: string): Copy => {
    if (copies.size >= maxCopies) {
      const [oldest] = [...copies].sort((a, b) => a[1].used - b[1].used);
      drop(oldest[0]);
    }
    const file = path.join(dir, `${id}.db`);
    fs.copyFileSync(shared.template, file);
    const db = new NodeSqliteDriver(file);
    db.exec(`PRAGMA max_page_count = ${MAX_DB_PAGES};`);
    const copy = { app: createApp(db, appOptions(id)), db, file, used: Date.now() };
    copies.set(id, copy);
    return copy;
  };

  const limit = (windowMs: number, max: number, message: string, skip?: (req: Request) => boolean) =>
    rateLimit({ windowMs, limit: max, keyGenerator: visitorKey, skip, standardHeaders: true, legacyHeaders: false, message: { code: 'RATE_LIMITED', message } });
  const reads = (req: Request) => req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS';
  const idOf = (req: Request) => {
    const found = /(?:^|;\s*)gf_preview=([^;]*)/.exec(req.headers.cookie ?? '')?.[1] ?? '';
    return ID.test(found) ? found : null;
  };

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use('/api', limit(60_000, 240, 'Too many requests. Wait a minute and try again.'));
  app.use('/api', limit(60_000, options.writesPerMinute ?? 60, 'Too many changes at once. Wait a minute and try again.', reads));
  app.use('/api/auth/login', limit(15 * 60_000, options.loginsPer15Min ?? 30, 'Too many sign-in attempts. Wait a few minutes and try again.', reads));
  const newCopies = limit(60 * 60_000, options.newCopiesPerHour ?? 12, 'You have opened many previews. Try again in an hour.', (req) => reads(req) || copies.has(idOf(req) ?? ''));

  app.use('/api/setup/initialize', (_req: Request, res: Response) => {
    res.status(403).json({ code: 'PREVIEW_ONLY', message: 'Setting up a workshop is turned off in the preview.' });
  });

  app.use('/api', newCopies);
  app.use(async (req, res, next) => {
    try {
      if (shared.day !== karachiDateString(new Date())) {
        refreshing ??= makeShared().finally(() => { refreshing = null; });
        await refreshing;
      }
      const isApi = req.path.startsWith('/api/');
      const id = idOf(req);
      if (!isApi) {
        // Opening a page hands out the cookie. The database is only made when something is changed.
        if (!id && req.method === 'GET' && !path.extname(req.path)) {
          res.cookie(DEMO_COOKIE, crypto.randomBytes(24).toString('hex'), { httpOnly: true, sameSite: 'lax', secure: getCookieSecure(), path: '/', maxAge: 24 * 60 * 60 * 1000 });
          res.setHeader('Cache-Control', 'no-store');
        }
        shared.app(req, res, next);
        return;
      }
      const copy = id ? copies.get(id) : undefined;
      if (copy) { copy.used = Date.now(); copy.app(req, res, next); return; }
      if (reads(req)) { shared.app(req, res, next); return; }
      if (!id) {
        res.status(403).json({ code: 'OPEN_PAGE_FIRST', message: 'Open the site in a browser with cookies turned on, then try again.' });
        return;
      }
      open(id).app(req, res, next);
    } catch (err) { next(err); }
  });

  return {
    app,
    copies: () => copies.size,
    close: () => {
      clearInterval(sweep);
      for (const id of [...copies.keys()]) drop(id);
      shared.db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
