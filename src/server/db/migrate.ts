import dotenv from 'dotenv';
import { NodeSqliteDriver } from './driver.js';
import { runMigrations } from './migrator.js';

dotenv.config();

const dbPath = process.env.DATABASE_PATH || './data/garageflow.db';
const db = new NodeSqliteDriver(dbPath);
try {
  const applied = runMigrations(db);
  if (applied.length === 0) {
    console.log('Database migrations: already up to date.');
  } else {
    console.log(`Database migrations applied: ${applied.join(', ')}`);
  }
} finally {
  db.close();
}
