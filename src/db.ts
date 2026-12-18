import { PrismaClient } from '@prisma/client';
import path from 'path';
import fs from 'fs';

// Ensure data directory exists for SQLite file
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, '..', 'data');

fs.mkdirSync(DATA_DIR, { recursive: true });

// Set DATABASE_URL — use DATA_DIR if set, else /data mount (Railway), else local data/
if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = `file:${path.join(DATA_DIR, 'receipts.db')}`;
}

const prisma = new PrismaClient();

export default prisma;
