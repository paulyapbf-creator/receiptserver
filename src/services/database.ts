import * as SQLite from 'expo-sqlite';
import type { Receipt, Trip, Customer, LocalPeriod, LocalPeriodType } from '../types';

let db: SQLite.SQLiteDatabase | null = null;

async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!db) {
    db = await SQLite.openDatabaseAsync('scanreceipt.db');
    await db.execAsync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS receipts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date TEXT NOT NULL,
        merchant_name TEXT NOT NULL,
        description TEXT DEFAULT '',
        amount REAL NOT NULL DEFAULT 0,
        image_uri TEXT DEFAULT '',
        raw_ocr_text TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS trips (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        description TEXT NOT NULL,
        date_from TEXT NOT NULL,
        date_to TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS customers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS local_periods (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        description TEXT NOT NULL,
        period_type TEXT NOT NULL DEFAULT 'adhoc',
        date_from TEXT NOT NULL,
        date_to TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
    // Migrations — add columns if they don't exist yet
    const migrations = [
      'ALTER TABLE receipts ADD COLUMN trip_id INTEGER REFERENCES trips(id)',
      'ALTER TABLE receipts ADD COLUMN customer_id INTEGER REFERENCES customers(id)',
      'ALTER TABLE receipts ADD COLUMN customer_name TEXT NOT NULL DEFAULT ""',
      'ALTER TABLE receipts ADD COLUMN currency TEXT NOT NULL DEFAULT "MYR"',
      'ALTER TABLE receipts ADD COLUMN local_id INTEGER REFERENCES local_periods(id)',
      'ALTER TABLE receipts ADD COLUMN cloudinary_url TEXT NOT NULL DEFAULT ""',
      'ALTER TABLE receipts ADD COLUMN ocr_hash TEXT NOT NULL DEFAULT ""',
    ];
    for (const sql of migrations) {
      try { await db.execAsync(sql); } catch { /* already exists */ }
    }
  }
  return db;
}

function rowToReceipt(row: Record<string, unknown>): Receipt {
  return {
    id: row.id as number,
    date: row.date as string,
    merchantName: row.merchant_name as string,
    description: row.description as string,
    amount: row.amount as number,
    currency: (row.currency as string) || 'MYR',
    imageUri: row.image_uri as string,
    cloudinaryUrl: (row.cloudinary_url as string) || '',
    ocrHash: (row.ocr_hash as string) || '',
    rawOcrText: row.raw_ocr_text as string,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
    tripId: (row.trip_id as number | null) ?? null,
    localId: (row.local_id as number | null) ?? null,
    customerId: (row.customer_id as number | null) ?? null,
    customerName: (row.customer_name as string) ?? '',
  };
}

function rowToCustomer(row: Record<string, unknown>): Customer {
  return {
    id: row.id as number,
    name: row.name as string,
    createdAt: row.created_at as string,
  };
}

function rowToTrip(row: Record<string, unknown>): Trip {
  return {
    id: row.id as number,
    description: row.description as string,
    dateFrom: row.date_from as string,
    dateTo: row.date_to as string,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

// ─── Receipts ────────────────────────────────────────────────────────────────

export async function getAllReceipts(): Promise<Receipt[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<Record<string, unknown>>(
    'SELECT * FROM receipts ORDER BY date DESC, created_at DESC'
  );
  return rows.map(rowToReceipt);
}

export async function getReceiptsByTrip(tripId: number): Promise<Receipt[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<Record<string, unknown>>(
    'SELECT * FROM receipts WHERE trip_id = ? ORDER BY date DESC',
    tripId
  );
  return rows.map(rowToReceipt);
}

export async function getUnassignedReceipts(): Promise<Receipt[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<Record<string, unknown>>(
    'SELECT * FROM receipts WHERE trip_id IS NULL ORDER BY date DESC'
  );
  return rows.map(rowToReceipt);
}

export async function getReceiptById(id: number): Promise<Receipt | null> {
  const database = await getDb();
  const row = await database.getFirstAsync<Record<string, unknown>>(
    'SELECT * FROM receipts WHERE id = ?',
    id
  );
  return row ? rowToReceipt(row) : null;
}

export async function findByOcrHash(hash: string): Promise<Receipt | null> {
  if (!hash) return null;
  const database = await getDb();
  const row = await database.getFirstAsync<Record<string, unknown>>(
    'SELECT * FROM receipts WHERE ocr_hash = ? LIMIT 1',
    hash
  );
  return row ? rowToReceipt(row) : null;
}

export async function findByDateMerchantAmount(
  date: string,
  merchantName: string,
  amount: number
): Promise<Receipt | null> {
  const database = await getDb();
  const row = await database.getFirstAsync<Record<string, unknown>>(
    'SELECT * FROM receipts WHERE date = ? AND merchant_name = ? AND amount = ? LIMIT 1',
    date,
    merchantName,
    amount
  );
  return row ? rowToReceipt(row) : null;
}

export async function insertReceipt(receipt: Omit<Receipt, 'id'>): Promise<number> {
  const database = await getDb();
  const now = new Date().toISOString();
  const result = await database.runAsync(
    `INSERT INTO receipts
       (date, merchant_name, description, amount, currency, image_uri, cloudinary_url, ocr_hash, raw_ocr_text,
        customer_id, customer_name, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    receipt.date,
    receipt.merchantName,
    receipt.description,
    receipt.amount,
    receipt.currency || 'MYR',
    receipt.imageUri || '',
    receipt.cloudinaryUrl || '',
    receipt.ocrHash || '',
    receipt.rawOcrText || '',
    receipt.customerId ?? null,
    receipt.customerName || '',
    now,
    now
  );
  return result.lastInsertRowId;
}

export async function updateReceipt(id: number, updates: Partial<Omit<Receipt, 'id' | 'createdAt'>>): Promise<void> {
  const database = await getDb();
  const now = new Date().toISOString();
  await database.runAsync(
    `UPDATE receipts SET
      date = COALESCE(?, date),
      merchant_name = COALESCE(?, merchant_name),
      description = COALESCE(?, description),
      amount = COALESCE(?, amount),
      currency = COALESCE(?, currency),
      image_uri = COALESCE(?, image_uri),
      cloudinary_url = COALESCE(?, cloudinary_url),
      ocr_hash = COALESCE(?, ocr_hash),
      raw_ocr_text = COALESCE(?, raw_ocr_text),
      customer_id = ?,
      customer_name = COALESCE(?, customer_name),
      updated_at = ?
     WHERE id = ?`,
    updates.date ?? null,
    updates.merchantName ?? null,
    updates.description ?? null,
    updates.amount ?? null,
    updates.currency ?? null,
    updates.imageUri ?? null,
    updates.cloudinaryUrl ?? null,
    updates.ocrHash ?? null,
    updates.rawOcrText ?? null,
    updates.customerId !== undefined ? updates.customerId : null,
    updates.customerName ?? null,
    now,
    id
  );
}

export async function assignReceiptToTrip(receiptId: number, tripId: number | null): Promise<void> {
  const database = await getDb();
  await database.runAsync(
    'UPDATE receipts SET trip_id = ?, updated_at = ? WHERE id = ?',
    tripId,
    new Date().toISOString(),
    receiptId
  );
}

export async function setTripReceipts(tripId: number, receiptIds: number[]): Promise<void> {
  const database = await getDb();
  const now = new Date().toISOString();
  // Unassign receipts currently in this trip that are no longer selected
  await database.runAsync(
    'UPDATE receipts SET trip_id = NULL, updated_at = ? WHERE trip_id = ?',
    now,
    tripId
  );
  // Assign the selected receipts
  for (const id of receiptIds) {
    await database.runAsync(
      'UPDATE receipts SET trip_id = ?, updated_at = ? WHERE id = ?',
      tripId,
      now,
      id
    );
  }
}

export async function deleteReceipt(id: number): Promise<void> {
  const database = await getDb();
  await database.runAsync('DELETE FROM receipts WHERE id = ?', id);
}

export async function getAllReceiptsAsJson(forSync = false): Promise<string> {
  const [receipts, trips, localPeriods] = await Promise.all([
    getAllReceipts(),
    getAllTrips(),
    getAllLocalPeriods(),
  ]);
  const tripMap = new Map(trips.map(t => [t.id, t]));
  const localMap = new Map(localPeriods.map(l => [l.id, l]));

  const enriched = receipts.map(r => {
    // For sync: replace local imageUri with cloudinaryUrl so server gets a usable URL
    const base = forSync ? { ...r, imageUri: r.cloudinaryUrl || '' } : r;
    if (r.tripId !== null && tripMap.has(r.tripId)) {
      const trip = tripMap.get(r.tripId)!;
      return { ...base, status: 'trip', assignment: { id: trip.id, description: trip.description, dateFrom: trip.dateFrom, dateTo: trip.dateTo } };
    }
    if (r.localId !== null && localMap.has(r.localId)) {
      const local = localMap.get(r.localId)!;
      return { ...base, status: 'local', assignment: { id: local.id, description: local.description, periodType: local.periodType, dateFrom: local.dateFrom, dateTo: local.dateTo } };
    }
    return { ...base, status: 'unassigned', assignment: null };
  });

  const payload: Record<string, unknown> = { receipts: enriched, exportedAt: new Date().toISOString() };
  if (forSync) {
    payload.trips = trips;
    payload.localPeriods = localPeriods;
  }
  return JSON.stringify(payload, null, 2);
}

export async function getAllReceiptsAsCsv(): Promise<string> {
  const [receipts, trips, localPeriods] = await Promise.all([
    getAllReceipts(),
    getAllTrips(),
    getAllLocalPeriods(),
  ]);
  const tripMap = new Map(trips.map(t => [t.id, t]));
  const localMap = new Map(localPeriods.map(l => [l.id, l]));

  const statusOrder: Record<string, number> = { trip: 0, local: 1, unassigned: 2 };

  const enriched = receipts.map(r => {
    let status: string;
    let assignment: string;
    let periodFrom: string;
    let periodTo: string;

    if (r.tripId !== null && tripMap.has(r.tripId)) {
      const trip = tripMap.get(r.tripId)!;
      status = 'trip';
      assignment = trip.description;
      periodFrom = trip.dateFrom;
      periodTo = trip.dateTo;
    } else if (r.localId !== null && localMap.has(r.localId)) {
      const local = localMap.get(r.localId)!;
      status = 'local';
      assignment = local.description;
      periodFrom = local.dateFrom;
      periodTo = local.dateTo;
    } else {
      status = 'unassigned';
      assignment = '';
      periodFrom = '';
      periodTo = '';
    }

    return { r, status, assignment, periodFrom, periodTo };
  });

  enriched.sort((a, b) => {
    const statusDiff = statusOrder[a.status] - statusOrder[b.status];
    if (statusDiff !== 0) return statusDiff;
    const assignDiff = a.assignment.localeCompare(b.assignment);
    if (assignDiff !== 0) return assignDiff;
    return a.r.date.localeCompare(b.r.date);
  });

  const header = 'ID,Date,Merchant Name,Category,Currency,Amount,Status,Assignment,Period From,Period To,Created At\n';
  const rows = enriched.map(({ r, status, assignment, periodFrom, periodTo }) => [
    r.id,
    r.date,
    `"${r.merchantName.replace(/"/g, '""')}"`,
    `"${r.description.replace(/"/g, '""')}"`,
    r.currency || 'MYR',
    r.amount.toFixed(2),
    status,
    `"${assignment.replace(/"/g, '""')}"`,
    periodFrom,
    periodTo,
    r.createdAt,
  ].join(','));
  return header + rows.join('\n');
}

export async function getReceiptCount(): Promise<number> {
  const database = await getDb();
  const row = await database.getFirstAsync<{ count: number }>('SELECT COUNT(*) as count FROM receipts');
  return row?.count ?? 0;
}

export async function getReceiptsWithImages(): Promise<{ id: number; imageUri: string; merchantName: string; date: string }[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<{ id: number; image_uri: string; merchant_name: string; date: string }>(
    "SELECT id, image_uri, merchant_name, date FROM receipts WHERE image_uri != '' AND image_uri IS NOT NULL ORDER BY date DESC"
  );
  return rows.map(r => ({ id: r.id, imageUri: r.image_uri, merchantName: r.merchant_name, date: r.date }));
}

export async function clearAllReceiptImages(): Promise<void> {
  const database = await getDb();
  await database.execAsync("UPDATE receipts SET image_uri = '' WHERE image_uri != '' AND image_uri IS NOT NULL");
}

// ─── Trips ───────────────────────────────────────────────────────────────────

export async function getAllTrips(): Promise<Trip[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<Record<string, unknown>>(
    'SELECT * FROM trips ORDER BY date_from DESC, created_at DESC'
  );
  return rows.map(rowToTrip);
}

export async function getTripById(id: number): Promise<Trip | null> {
  const database = await getDb();
  const row = await database.getFirstAsync<Record<string, unknown>>(
    'SELECT * FROM trips WHERE id = ?',
    id
  );
  return row ? rowToTrip(row) : null;
}

export async function insertTrip(trip: Omit<Trip, 'id' | 'createdAt' | 'updatedAt'>): Promise<number> {
  const database = await getDb();
  const now = new Date().toISOString();
  const result = await database.runAsync(
    'INSERT INTO trips (description, date_from, date_to, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
    trip.description,
    trip.dateFrom,
    trip.dateTo,
    now,
    now
  );
  return result.lastInsertRowId;
}

export async function updateTrip(id: number, updates: Partial<Omit<Trip, 'id' | 'createdAt'>>): Promise<void> {
  const database = await getDb();
  const now = new Date().toISOString();
  await database.runAsync(
    `UPDATE trips SET
      description = COALESCE(?, description),
      date_from = COALESCE(?, date_from),
      date_to = COALESCE(?, date_to),
      updated_at = ?
     WHERE id = ?`,
    updates.description ?? null,
    updates.dateFrom ?? null,
    updates.dateTo ?? null,
    now,
    id
  );
}

export async function deleteTrip(id: number): Promise<void> {
  const database = await getDb();
  // Unassign receipts first
  await database.runAsync(
    'UPDATE receipts SET trip_id = NULL, updated_at = ? WHERE trip_id = ?',
    new Date().toISOString(),
    id
  );
  await database.runAsync('DELETE FROM trips WHERE id = ?', id);
}

// ─── Local Periods ────────────────────────────────────────────────────────────

function rowToLocalPeriod(row: Record<string, unknown>): LocalPeriod {
  return {
    id: row.id as number,
    description: row.description as string,
    periodType: (row.period_type as LocalPeriodType) || 'adhoc',
    dateFrom: row.date_from as string,
    dateTo: row.date_to as string,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

export async function getReceiptsByDateRange(dateFrom: string, dateTo: string): Promise<Receipt[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<Record<string, unknown>>(
    'SELECT * FROM receipts WHERE date >= ? AND date <= ? ORDER BY date DESC, created_at DESC',
    dateFrom,
    dateTo
  );
  return rows.map(rowToReceipt);
}

export async function getReceiptsByLocalPeriod(localId: number): Promise<Receipt[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<Record<string, unknown>>(
    'SELECT * FROM receipts WHERE local_id = ? ORDER BY date DESC, created_at DESC',
    localId
  );
  return rows.map(rowToReceipt);
}

export async function setLocalReceipts(localId: number, receiptIds: number[]): Promise<void> {
  const database = await getDb();
  const now = new Date().toISOString();
  // Unassign receipts currently in this local period that are no longer selected
  await database.runAsync(
    'UPDATE receipts SET local_id = NULL, updated_at = ? WHERE local_id = ?',
    now,
    localId
  );
  // Assign selected receipts (only if not already in a trip)
  for (const id of receiptIds) {
    await database.runAsync(
      'UPDATE receipts SET local_id = ?, updated_at = ? WHERE id = ? AND trip_id IS NULL',
      localId,
      now,
      id
    );
  }
}

export async function getAllLocalPeriods(): Promise<LocalPeriod[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<Record<string, unknown>>(
    'SELECT * FROM local_periods ORDER BY date_from DESC, created_at DESC'
  );
  return rows.map(rowToLocalPeriod);
}

export async function getLocalPeriodById(id: number): Promise<LocalPeriod | null> {
  const database = await getDb();
  const row = await database.getFirstAsync<Record<string, unknown>>(
    'SELECT * FROM local_periods WHERE id = ?',
    id
  );
  return row ? rowToLocalPeriod(row) : null;
}

export async function insertLocalPeriod(period: Omit<LocalPeriod, 'id' | 'createdAt' | 'updatedAt'>): Promise<number> {
  const database = await getDb();
  const now = new Date().toISOString();
  const result = await database.runAsync(
    'INSERT INTO local_periods (description, period_type, date_from, date_to, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    period.description,
    period.periodType,
    period.dateFrom,
    period.dateTo,
    now,
    now
  );
  return result.lastInsertRowId;
}

export async function updateLocalPeriod(id: number, updates: Partial<Omit<LocalPeriod, 'id' | 'createdAt'>>): Promise<void> {
  const database = await getDb();
  const now = new Date().toISOString();
  await database.runAsync(
    `UPDATE local_periods SET
      description = COALESCE(?, description),
      period_type = COALESCE(?, period_type),
      date_from = COALESCE(?, date_from),
      date_to = COALESCE(?, date_to),
      updated_at = ?
     WHERE id = ?`,
    updates.description ?? null,
    updates.periodType ?? null,
    updates.dateFrom ?? null,
    updates.dateTo ?? null,
    now,
    id
  );
}

export async function deleteLocalPeriod(id: number): Promise<void> {
  const database = await getDb();
  await database.runAsync(
    'UPDATE receipts SET local_id = NULL, updated_at = ? WHERE local_id = ?',
    new Date().toISOString(),
    id
  );
  await database.runAsync('DELETE FROM local_periods WHERE id = ?', id);
}

// ─── Customers ────────────────────────────────────────────────────────────────

export async function getAllCustomers(): Promise<Customer[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<Record<string, unknown>>(
    'SELECT * FROM customers ORDER BY name ASC'
  );
  return rows.map(rowToCustomer);
}

export async function searchCustomers(query: string): Promise<Customer[]> {
  const database = await getDb();
  const rows = await database.getAllAsync<Record<string, unknown>>(
    'SELECT * FROM customers WHERE name LIKE ? ORDER BY name ASC LIMIT 10',
    `%${query}%`
  );
  return rows.map(rowToCustomer);
}

export async function findCustomerByName(name: string): Promise<Customer | null> {
  const database = await getDb();
  const row = await database.getFirstAsync<Record<string, unknown>>(
    'SELECT * FROM customers WHERE name = ? COLLATE NOCASE',
    name.trim()
  );
  return row ? rowToCustomer(row) : null;
}

/** Insert if not exists, return the customer id */
export async function upsertCustomer(name: string): Promise<number> {
  const existing = await findCustomerByName(name);
  if (existing) return existing.id;
  const database = await getDb();
  const result = await database.runAsync(
    'INSERT INTO customers (name, created_at) VALUES (?, ?)',
    name.trim(),
    new Date().toISOString()
  );
  return result.lastInsertRowId;
}

export async function deleteCustomer(id: number): Promise<void> {
  const database = await getDb();
  // Unassign receipts from this customer
  await database.runAsync(
    'UPDATE receipts SET customer_id = NULL, customer_name = "", updated_at = ? WHERE customer_id = ?',
    new Date().toISOString(),
    id
  );
  await database.runAsync('DELETE FROM customers WHERE id = ?', id);
}
