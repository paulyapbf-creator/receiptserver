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

export default router;
