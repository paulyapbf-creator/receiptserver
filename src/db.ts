import { PrismaClient } from '@prisma/client';
import path from 'path';
import fs from 'fs';

// Ensure data directory exists for SQLite file
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, '..', 'data');

console.log('[db] DATA_DIR:', DATA_DIR);
console.log('[db] DATABASE_URL env:', process.env.DATABASE_URL ?? '(not set)');

try {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  console.log('[db] mkdirSync OK');
} catch (e) {
  console.error('[db] mkdirSync failed:', e);
}

// Log directory stat
try {
  const stat = fs.statSync(DATA_DIR);
  console.log('[db] DATA_DIR stat mode:', stat.mode.toString(8));
} catch (e) {
  console.error('[db] DATA_DIR stat failed:', e);
}

const dbPath = path.join(DATA_DIR, 'receipts.db');
const dbUrl = process.env.DATABASE_URL ?? `file:${dbPath}`;
console.log('[db] dbUrl:', dbUrl);

// Touch the file so SQLite doesn't have to create it
try {
  fs.closeSync(fs.openSync(dbPath, 'a'));
  console.log('[db] touch receipts.db OK');
} catch (e) {
  console.error('[db] touch receipts.db failed:', e);
}

const prisma = new PrismaClient({
  datasources: { db: { url: dbUrl } },
});

export default prisma;
