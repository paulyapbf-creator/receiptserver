import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'path';

import receiptsRouter from './routes/receipts';
import tripsRouter from './routes/trips';
import localPeriodsRouter from './routes/localPeriods';
import versionRouter from './routes/version';
import statsRouter from './routes/stats';
import downloadsRouter from './routes/downloads';
import prisma from './db';

async function runMigrations() {
  // Base tables (safe on fresh DB)
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "Receipt" (
      "id"              INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
      "sourceId"        INTEGER NOT NULL UNIQUE DEFAULT 0,
      "date"            TEXT NOT NULL,
      "merchantName"    TEXT NOT NULL,
      "description"     TEXT NOT NULL DEFAULT '',
      "amount"          REAL NOT NULL DEFAULT 0,
      "currency"        TEXT NOT NULL DEFAULT 'MYR',
      "imageUri"        TEXT NOT NULL DEFAULT '',
      "cloudinaryUrl"   TEXT NOT NULL DEFAULT '',
      "ocrHash"         TEXT NOT NULL DEFAULT '',
      "rawOcrText"      TEXT NOT NULL DEFAULT '',
      "status"          TEXT NOT NULL DEFAULT 'unassigned',
      "syncedAt"        TEXT NOT NULL DEFAULT '',
      "deviceCreatedAt" TEXT NOT NULL DEFAULT '',
      "tripId"          INTEGER,
      "localId"         INTEGER
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "SyncLog" (
      "id"            INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
      "syncedAt"      TEXT NOT NULL,
      "count"         INTEGER NOT NULL,
      "clientVersion" TEXT NOT NULL DEFAULT ''
    )
  `);
  try { await prisma.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "Receipt_sourceId_key" ON "Receipt"("sourceId")`); } catch { /* exists */ }

  // ADD COLUMN migrations for existing deployments that have an older schema
  try { await prisma.$executeRawUnsafe(`ALTER TABLE "Receipt" ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'MYR'`); } catch { /* exists */ }

  // New Receipt columns (trips/local period sync)
  try { await prisma.$executeRawUnsafe(`ALTER TABLE "Receipt" ADD COLUMN "cloudinaryUrl" TEXT NOT NULL DEFAULT ''`); } catch { /* exists */ }
  try { await prisma.$executeRawUnsafe(`ALTER TABLE "Receipt" ADD COLUMN "ocrHash" TEXT NOT NULL DEFAULT ''`); } catch { /* exists */ }
  try { await prisma.$executeRawUnsafe(`ALTER TABLE "Receipt" ADD COLUMN "rawOcrText" TEXT NOT NULL DEFAULT ''`); } catch { /* exists */ }
  try { await prisma.$executeRawUnsafe(`ALTER TABLE "Receipt" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'unassigned'`); } catch { /* exists */ }
  try { await prisma.$executeRawUnsafe(`ALTER TABLE "Receipt" ADD COLUMN "deviceCreatedAt" TEXT NOT NULL DEFAULT ''`); } catch { /* exists */ }
  try { await prisma.$executeRawUnsafe(`ALTER TABLE "Receipt" ADD COLUMN "tripId" INTEGER`); } catch { /* exists */ }
  try { await prisma.$executeRawUnsafe(`ALTER TABLE "Receipt" ADD COLUMN "localId" INTEGER`); } catch { /* exists */ }

  // Trip table
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "Trip" (
      "id"          INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
      "sourceId"    INTEGER NOT NULL UNIQUE DEFAULT 0,
      "description" TEXT NOT NULL,
      "dateFrom"    TEXT NOT NULL DEFAULT '',
      "dateTo"      TEXT NOT NULL DEFAULT '',
      "syncedAt"    TEXT NOT NULL DEFAULT ''
    )
  `);

  // LocalPeriod table
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "LocalPeriod" (
      "id"          INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
      "sourceId"    INTEGER NOT NULL UNIQUE DEFAULT 0,
      "description" TEXT NOT NULL,
      "periodType"  TEXT NOT NULL DEFAULT 'monthly',
      "dateFrom"    TEXT NOT NULL DEFAULT '',
      "dateTo"      TEXT NOT NULL DEFAULT '',
      "syncedAt"    TEXT NOT NULL DEFAULT ''
    )
  `);
}

async function main() {
  await runMigrations();
  console.log('Migrations complete.');

  const app = express();
  const PORT = Number(process.env.PORT) || 3001;

  app.use(cors());
  app.use(express.json({ limit: '50mb' }));

  // ─── API Routes ───────────────────────────────────────────────────────────────
  app.use('/api/receipts',      receiptsRouter);
  app.use('/api/trips',         tripsRouter);
  app.use('/api/local-periods', localPeriodsRouter);
  app.use('/api/version',       versionRouter);
  app.use('/api/stats',         statsRouter);
  app.use('/api/downloads',     downloadsRouter);

  // ─── Serve uploaded APKs ──────────────────────────────────────────────────────
  const dataDir = process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : path.join(__dirname, '..', 'data');
  app.use('/downloads', express.static(path.join(dataDir, 'downloads')));

  // ─── Serve React frontend in production ───────────────────────────────────────
  const clientDist = path.join(__dirname, '..', 'client', 'dist');
  if (process.env.NODE_ENV === 'production') {
    app.use(express.static(clientDist));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  app.listen(PORT, () => {
    console.log(`ScanReceipt server running on http://localhost:${PORT}`);
    if (process.env.NODE_ENV !== 'production') {
      console.log(`API available at http://localhost:${PORT}/api`);
      console.log(`Frontend dev server: http://localhost:5173`);
    }
  });
}

main().catch(err => {
  console.error('Startup failed:', err);
  process.exit(1);
});
