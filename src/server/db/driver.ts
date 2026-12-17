import fs from 'node:fs';
import path from 'node:path';
import { backup, DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { AppError } from '../errors.js';

export type SqlParam = SQLInputValue;

export interface RunResult {
  changes: number | bigint;
  lastInsertRowid: number | bigint;
}

export interface IntegrityCheckResult {
  ok: boolean;
  integrityResult: string;
  foreignKeyIssues: number;
}

/**
 * Isolated database abstraction so SQLite via node:sqlite can be swapped
 * for better-sqlite3 or PostgreSQL in the future without changing repositories.
 */
export interface DatabaseDriver {
  readonly databasePath: string;
  all<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): T[];
  get<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): T | undefined;
  run(sql: string, params?: SqlParam[]): RunResult;
  exec(sql: string): void;
  transaction<T>(fn: () => T): T;
  backupTo(destinationPath: string): Promise<void>;
  checkIntegrity(): IntegrityCheckResult;
  isWriteLocked(): boolean;
  withWriteLock<T>(fn: () => Promise<T>): Promise<T>;
  closeForRestore(): void;
  reopen(): void;
  checkpointAndClose(): void;
  close(): void;
}

export class NodeSqliteDriver implements DatabaseDriver {
  readonly databasePath: string;
  private db: DatabaseSync | null = null;
  private txDepth = 0;
  private writeLocked = false;

  constructor(databasePath: string) {
    this.databasePath = databasePath;
    this.openInternal();
  }

  private openInternal(): void {
    if (this.databasePath !== ':memory:') {
      const dir = path.dirname(path.resolve(this.databasePath));
      fs.mkdirSync(dir, { recursive: true });
    }
    const instance = new DatabaseSync(this.databasePath);
    if (this.databasePath !== ':memory:') {
      instance.exec('PRAGMA journal_mode = WAL;');
    }
    instance.exec('PRAGMA foreign_keys = ON;');
    instance.exec('PRAGMA busy_timeout = 5000;');
    this.db = instance;
    this.txDepth = 0;
  }

  private getDb(): DatabaseSync {
    if (!this.db) {
      throw new AppError(
        503,
        'DATABASE_UNAVAILABLE',
        'Database connection is temporarily closed during maintenance.'
      );
    }
    return this.db;
  }

  all<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): T[] {
    const stmt = this.getDb().prepare(sql);
    return stmt.all(...params) as T[];
  }

  get<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): T | undefined {
    const stmt = this.getDb().prepare(sql);
    return stmt.get(...params) as T | undefined;
  }

  run(sql: string, params: SqlParam[] = []): RunResult {
    const stmt = this.getDb().prepare(sql);
    return stmt.run(...params);
  }

  exec(sql: string): void {
    this.getDb().exec(sql);
  }

  transaction<T>(fn: () => T): T {
    const db = this.getDb();
    const savepointName = `sp_${this.txDepth + 1}`;
    const isTopLevel = this.txDepth === 0;
    this.txDepth += 1;

    if (isTopLevel) {
      db.exec('BEGIN IMMEDIATE');
    } else {
      db.exec(`SAVEPOINT ${savepointName}`);
    }

    try {
      const result = fn();
      if (isTopLevel) {
        db.exec('COMMIT');
      } else {
        db.exec(`RELEASE SAVEPOINT ${savepointName}`);
      }
      return result;
    } catch (error) {
      if (isTopLevel) {
        db.exec('ROLLBACK');
      } else {
        db.exec(`ROLLBACK TO SAVEPOINT ${savepointName}`);
        db.exec(`RELEASE SAVEPOINT ${savepointName}`);
      }
      throw error;
    } finally {
      this.txDepth -= 1;
    }
  }

  async backupTo(destinationPath: string): Promise<void> {
    const db = this.getDb();
    const resolvedDest = path.resolve(destinationPath);
    fs.mkdirSync(path.dirname(resolvedDest), { recursive: true });
    if (fs.existsSync(resolvedDest)) {
      fs.unlinkSync(resolvedDest);
    }
    await backup(db, resolvedDest);
  }

  checkIntegrity(): IntegrityCheckResult {
    const db = this.getDb();
    const integrityRows = db.prepare('PRAGMA integrity_check;').all() as Array<{
      integrity_check?: string;
    }>;
    const integrityResult =
      integrityRows.map((row) => row.integrity_check ?? '').join('; ') || 'unknown';
    const fkRows = db.prepare('PRAGMA foreign_key_check;').all();
    return {
      ok: integrityResult.toLowerCase() === 'ok' && fkRows.length === 0,
      integrityResult,
      foreignKeyIssues: fkRows.length,
    };
  }

  isWriteLocked(): boolean {
    return this.writeLocked;
  }

  async withWriteLock<T>(fn: () => Promise<T>): Promise<T> {
    if (this.writeLocked) {
      throw new AppError(
        409,
        'MAINTENANCE_IN_PROGRESS',
        'A database restore or maintenance operation is already running.'
      );
    }
    this.writeLocked = true;
    try {
      return await fn();
    } finally {
      this.writeLocked = false;
    }
  }

  closeForRestore(): void {
    if (!this.db) {
      return;
    }
    if (this.databasePath !== ':memory:') {
      try {
        this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      } catch {
        // Proceed with close even if checkpoint fails
      }
    }
    this.db.close();
    this.db = null;
    this.txDepth = 0;
  }

  reopen(): void {
    if (this.db) {
      this.closeForRestore();
    }
    this.openInternal();
  }

  checkpointAndClose(): void {
    this.closeForRestore();
  }

  close(): void {
    this.closeForRestore();
  }
}
