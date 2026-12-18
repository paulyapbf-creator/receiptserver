import { PrismaClient } from '@prisma/client';
import path from 'path';
import fs from 'fs';

// Ensure data directory exists for SQLite file
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, '..', 'data');

fs.mkdirSync(DATA_DIR, { recursive: true });

const dbUrl = process.env.DATABASE_URL ?? `file:${path.join(DATA_DIR, 'receipts.db')}`;

const prisma = new PrismaClient({
  datasources: { db: { url: dbUrl } },
});

export default prisma;
