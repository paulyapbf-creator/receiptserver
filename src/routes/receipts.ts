import { Router, Request, Response } from 'express';
import prisma from '../db';
import type { MobileReceipt, MobileTrip, MobileLocalPeriod, SyncPayload } from '../types';
import { broadcast } from '../sseClients';

const router = Router();

// ─── POST /api/receipts/sync ──────────────────────────────────────────────────
router.post('/sync', async (req: Request, res: Response) => {
  const body = req.body as SyncPayload;

  if (!body || !Array.isArray(body.receipts)) {
    res.status(400).json({ error: 'Invalid payload: expected { receipts: [...] }' });
    return;
  }

  const now = new Date().toISOString();
  const clientVersion = (req.headers['x-client-version'] as string) || 'unknown';
  const valid = body.receipts.filter((r: MobileReceipt) => r.date && r.merchantName);
  let trips: MobileTrip[] = Array.isArray(body.trips) ? body.trips : [];
  let localPeriods: MobileLocalPeriod[] = Array.isArray(body.localPeriods) ? body.localPeriods : [];

  // Older app versions don't send trips/localPeriods arrays — reconstruct from receipt assignments
  if (trips.length === 0) {
    const seen = new Map<number, MobileTrip>();
    for (const r of valid) {
      if (r.status === 'trip' && r.tripId != null && r.assignment) {
        if (!seen.has(r.tripId)) {
          seen.set(r.tripId, { id: r.tripId, description: r.assignment.description || '', dateFrom: r.assignment.dateFrom || '', dateTo: r.assignment.dateTo || '' });
        }
      }
    }
    trips = [...seen.values()];
  }
  if (localPeriods.length === 0) {
    const seen = new Map<number, MobileLocalPeriod>();
    for (const r of valid) {
      if (r.status === 'local' && r.localId != null && r.assignment) {
        if (!seen.has(r.localId)) {
          seen.set(r.localId, { id: r.localId, description: r.assignment.description || '', periodType: r.assignment.periodType || 'monthly', dateFrom: r.assignment.dateFrom || '', dateTo: r.assignment.dateTo || '' });
        }
      }
    }
    localPeriods = [...seen.values()];
  }

  try {
    // 1. Upsert trips
    for (const t of trips) {
      const tripType = (t as { tripType?: string }).tripType || 'oversea';
      await prisma.trip.upsert({
        where:  { sourceId: t.id },
        update: { description: t.description, tripType, dateFrom: t.dateFrom || '', dateTo: t.dateTo || '', syncedAt: now },
        create: { sourceId: t.id, description: t.description, tripType, dateFrom: t.dateFrom || '', dateTo: t.dateTo || '', syncedAt: now },
      });
    }

    // 2. Upsert local periods
    for (const lp of localPeriods) {
      await prisma.localPeriod.upsert({
        where:  { sourceId: lp.id },
        update: { description: lp.description, periodType: lp.periodType || 'monthly', dateFrom: lp.dateFrom || '', dateTo: lp.dateTo || '', syncedAt: now },
        create: { sourceId: lp.id, description: lp.description, periodType: lp.periodType || 'monthly', dateFrom: lp.dateFrom || '', dateTo: lp.dateTo || '', syncedAt: now },
      });
    }

    // 3. Build sourceId → server id maps
    const tripMap = new Map<number, number>();
    for (const t of trips) {
      const row = await prisma.trip.findUnique({ where: { sourceId: t.id }, select: { id: true } });
      if (row) tripMap.set(t.id, row.id);
    }
    const localMap = new Map<number, number>();
    for (const lp of localPeriods) {
      const row = await prisma.localPeriod.findUnique({ where: { sourceId: lp.id }, select: { id: true } });
      if (row) localMap.set(lp.id, row.id);
    }

    // 4. Upsert receipts
    await prisma.$transaction(
      valid.map((item: MobileReceipt) => {
        const serverTripId  = item.tripId  != null ? (tripMap.get(item.tripId)   ?? null) : null;
        const serverLocalId = item.localId != null ? (localMap.get(item.localId) ?? null) : null;
        const status = item.status || (serverTripId ? 'trip' : serverLocalId ? 'local' : 'unassigned');
        const baseData = {
          date:            item.date,
          merchantName:    item.merchantName,
          description:     item.description  || '',
          amount:          item.amount        ?? 0,
          currency:        item.currency      || 'MYR',
          imageUri:        item.imageUri      || '',
          ocrHash:         item.ocrHash       || '',
          rawOcrText:      item.rawOcrText    || '',
          status,
          tripId:          serverTripId,
          localId:         serverLocalId,
          syncedAt:        now,
          deviceCreatedAt: item.createdAt     || '',
        };
        // Only overwrite cloudinaryUrl on the server if the client sent a non-empty value.
        // This prevents stripping stored images when the mobile strips data URIs from the payload.
        const createData = { ...baseData, cloudinaryUrl: item.cloudinaryUrl || '' };
        const updateData = item.cloudinaryUrl
          ? { ...baseData, cloudinaryUrl: item.cloudinaryUrl }
          : baseData;
        return prisma.receipt.upsert({
          where:  { sourceId: item.id ?? 0 },
          update: updateData,
          create: { sourceId: item.id ?? 0, ...createData },
        });
      })
    );

    await prisma.syncLog.create({
      data: { syncedAt: now, count: valid.length, clientVersion },
    });

    broadcast('sync', { count: valid.length, syncedAt: now, clientVersion });

    res.json({ success: true, message: `${valid.length} receipts synced.`, syncedAt: now });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('Sync error:', message);
    res.status(500).json({ error: 'Sync failed', detail: message });
  }
});

// ─── GET /api/receipts/export/csv ─────────────────────────────────────────────
router.get('/export/csv', async (req: Request, res: Response) => {
  const receipts = await prisma.receipt.findMany({
    orderBy: [{ status: 'asc' }, { date: 'desc' }],
    include: { trip: true, localPeriod: true },
  });
  const header = 'ID,Date,Merchant,Category,Currency,Amount,Status,Assignment,Period From,Period To,Synced At\n';
  const rows = receipts.map(r => {
    const assignment = r.trip?.description || r.localPeriod?.description || '';
    const periodFrom = r.trip?.dateFrom || r.localPeriod?.dateFrom || '';
    const periodTo   = r.trip?.dateTo   || r.localPeriod?.dateTo   || '';
    return [r.id, r.date, `"${r.merchantName.replace(/"/g,'""')}"`, `"${r.description.replace(/"/g,'""')}"`,
      r.currency, r.amount.toFixed(2), r.status, `"${assignment}"`, periodFrom, periodTo, r.syncedAt].join(',');
  });
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="receipts_${new Date().toISOString().split('T')[0]}.csv"`);
  res.send(header + rows.join('\n'));
});

// ─── GET /api/receipts/export/json ────────────────────────────────────────────
router.get('/export/json', async (req: Request, res: Response) => {
  const receipts = await prisma.receipt.findMany({
    orderBy: { date: 'desc' },
    include: { trip: true, localPeriod: true },
  });
  res.setHeader('Content-Disposition', `attachment; filename="receipts_${new Date().toISOString().split('T')[0]}.json"`);
  res.json({ receipts, exportedAt: new Date().toISOString() });
});

// ─── GET /api/receipts ────────────────────────────────────────────────────────
router.get('/', async (req: Request, res: Response) => {
  const { sort = 'date', order = 'desc', q = '', currency = '', status = '', tripId = '', localId = '' } = req.query as Record<string, string>;

  const SORT_MAP: Record<string, string> = {
    date: 'date', merchantName: 'merchantName', description: 'description', amount: 'amount', syncedAt: 'syncedAt',
  };
  const sortField = SORT_MAP[sort] ?? 'date';
  const sortOrder = order === 'asc' ? 'asc' : 'desc';

  const where: Record<string, unknown> = {};
  if (currency) where.currency = currency;
  if (status)   where.status   = status;
  if (tripId)   where.tripId   = parseInt(tripId);
  if (localId)  where.localId  = parseInt(localId);
  if (q) {
    where.OR = [
      { merchantName: { contains: q } },
      { description:  { contains: q } },
      { date:         { contains: q } },
    ];
  }

  const receipts = await prisma.receipt.findMany({
    where,
    orderBy: { [sortField]: sortOrder },
    include: { trip: true, localPeriod: true },
  });

  // Strip cloudinaryUrl from list to keep response small (data URIs can be large)
  // Full image is returned by GET /api/receipts/:id
  const result = receipts.map(r => ({ ...r, cloudinaryUrl: '' }));

  res.json({ receipts: result, total: receipts.length });
});

// ─── GET /api/receipts/:id ────────────────────────────────────────────────────
router.get('/:id', async (req: Request, res: Response) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: 'Invalid ID' }); return; }
  const receipt = await prisma.receipt.findUnique({ where: { id } });
  if (!receipt) { res.status(404).json({ error: 'Receipt not found' }); return; }
  res.json(receipt);
});

// ─── PATCH /api/receipts/:id ─────────────────────────────────────────────────
router.patch('/:id', async (req: Request, res: Response) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: 'Invalid ID' }); return; }
  const { date, merchantName, description, amount, currency } = req.body as {
    date?: string; merchantName?: string; description?: string; amount?: number; currency?: string;
  };
  try {
    const receipt = await prisma.receipt.update({
      where: { id },
      data: {
        ...(date        !== undefined && { date }),
        ...(merchantName !== undefined && { merchantName }),
        ...(description !== undefined && { description }),
        ...(amount      !== undefined && { amount: Number(amount) }),
        ...(currency    !== undefined && { currency }),
      },
    });
    res.json({ receipt });
  } catch {
    res.status(404).json({ error: 'Receipt not found' });
  }
});

// ─── PATCH /api/receipts/:id/assign ──────────────────────────────────────────
router.patch('/:id/assign', async (req: Request, res: Response) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: 'Invalid ID' }); return; }

  const { type, refId } = req.body as { type: 'trip' | 'local' | 'unassigned'; refId?: number };

  if (!['trip', 'local', 'unassigned'].includes(type)) {
    res.status(400).json({ error: 'type must be trip, local, or unassigned' });
    return;
  }

  const data: Record<string, unknown> = { status: type, tripId: null, localId: null };
  if (type === 'trip'  && refId) data.tripId  = refId;
  if (type === 'local' && refId) data.localId = refId;

  try {
    const receipt = await prisma.receipt.update({
      where: { id },
      data,
      include: { trip: true, localPeriod: true },
    });
    res.json({ receipt });
  } catch {
    res.status(404).json({ error: 'Receipt not found' });
  }
});

// ─── DELETE /api/receipts/:id ─────────────────────────────────────────────────
router.delete('/:id', async (req: Request, res: Response) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: 'Invalid ID' }); return; }
  try {
    await prisma.receipt.delete({ where: { id } });
    res.json({ success: true });
  } catch {
    res.status(404).json({ error: 'Receipt not found' });
  }
});

// ─── DELETE /api/receipts (bulk) ──────────────────────────────────────────────
router.delete('/', async (req: Request, res: Response) => {
  const { ids } = req.body as { ids?: number[] };
  if (!Array.isArray(ids) || ids.length === 0) {
    res.status(400).json({ error: 'ids array required' }); return;
  }
  const intIds = ids.map(Number).filter(n => !isNaN(n));
  const { count } = await prisma.receipt.deleteMany({ where: { id: { in: intIds } } });
  res.json({ success: true, deleted: count });
});

export default router;
