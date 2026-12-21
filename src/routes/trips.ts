import { Router, Request, Response } from 'express';
import prisma from '../db';

const router = Router();

// ─── GET /api/trips ───────────────────────────────────────────────────────────
router.get('/', async (_req: Request, res: Response) => {
  const trips = await prisma.trip.findMany({
    orderBy: { dateFrom: 'desc' },
    include: { receipts: { select: { amount: true, currency: true } } },
  });

  const result = trips.map(t => {
    const totals: Record<string, number> = {};
    for (const r of t.receipts) {
      totals[r.currency] = (totals[r.currency] || 0) + r.amount;
    }
    return { ...t, receiptCount: t.receipts.length, totals };
  });

  res.json({ trips: result });
});

// ─── GET /api/trips/:id/receipts ──────────────────────────────────────────────
router.get('/:id/receipts', async (req: Request, res: Response) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: 'Invalid ID' }); return; }

  const trip = await prisma.trip.findUnique({
    where: { id },
    include: { receipts: { orderBy: { date: 'desc' } } },
  });
  if (!trip) { res.status(404).json({ error: 'Trip not found' }); return; }

  const totals: Record<string, number> = {};
  for (const r of trip.receipts) {
    totals[r.currency] = (totals[r.currency] || 0) + r.amount;
  }

  res.json({ trip: { ...trip, totals } });
});

// ─── POST /api/trips ──────────────────────────────────────────────────────────
router.post('/', async (req: Request, res: Response) => {
  const { description, tripType, dateFrom, dateTo } = req.body;
  if (!description) { res.status(400).json({ error: 'description is required' }); return; }
  try {
    const trip = await prisma.trip.create({
      data: { sourceId: -(Math.floor(Math.random() * 2000000000) + 1), description, tripType: tripType || 'oversea', dateFrom: dateFrom || '', dateTo: dateTo || '', syncedAt: '' },
    });
    res.json({ trip });
  } catch (e: unknown) { res.status(500).json({ error: e instanceof Error ? e.message : 'Create failed' }); }
});

// ─── PATCH /api/trips/:id ─────────────────────────────────────────────────────
router.patch('/:id', async (req: Request, res: Response) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: 'Invalid ID' }); return; }
  const { description, tripType, dateFrom, dateTo } = req.body;
  try {
    const trip = await prisma.trip.update({
      where: { id },
      data: {
        ...(description !== undefined && { description }),
        ...(tripType !== undefined && { tripType }),
        ...(dateFrom !== undefined && { dateFrom }),
        ...(dateTo !== undefined && { dateTo }),
      },
    });
    res.json({ trip });
  } catch { res.status(404).json({ error: 'Trip not found' }); }
});

// ─── DELETE /api/trips/:id ────────────────────────────────────────────────────
router.delete('/:id', async (req: Request, res: Response) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: 'Invalid ID' }); return; }
  try {
    await prisma.receipt.updateMany({ where: { tripId: id }, data: { tripId: null, status: 'unassigned' } });
    await prisma.trip.delete({ where: { id } });
    res.json({ success: true });
  } catch { res.status(404).json({ error: 'Trip not found' }); }
});

export default router;
