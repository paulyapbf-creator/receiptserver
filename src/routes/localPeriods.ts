import { Router, Request, Response } from 'express';
import prisma from '../db';

const router = Router();

// ─── GET /api/local-periods ───────────────────────────────────────────────────
router.get('/', async (_req: Request, res: Response) => {
  const periods = await prisma.localPeriod.findMany({
    orderBy: { dateFrom: 'desc' },
    include: { receipts: { select: { amount: true, currency: true } } },
  });

  const result = periods.map(lp => {
    const totals: Record<string, number> = {};
    for (const r of lp.receipts) {
      totals[r.currency] = (totals[r.currency] || 0) + r.amount;
    }
    return { ...lp, receiptCount: lp.receipts.length, totals };
  });

  res.json({ localPeriods: result });
});

// ─── GET /api/local-periods/:id/receipts ─────────────────────────────────────
router.get('/:id/receipts', async (req: Request, res: Response) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: 'Invalid ID' }); return; }

  const period = await prisma.localPeriod.findUnique({
    where: { id },
    include: { receipts: { orderBy: { date: 'desc' } } },
  });
  if (!period) { res.status(404).json({ error: 'Local period not found' }); return; }

  const totals: Record<string, number> = {};
  for (const r of period.receipts) {
    totals[r.currency] = (totals[r.currency] || 0) + r.amount;
  }

  res.json({ localPeriod: { ...period, totals } });
});

// ─── POST /api/local-periods ──────────────────────────────────────────────────
router.post('/', async (req: Request, res: Response) => {
  const { description, periodType, dateFrom, dateTo } = req.body;
  if (!description) { res.status(400).json({ error: 'description is required' }); return; }
  try {
    const period = await prisma.localPeriod.create({
      data: { sourceId: -(Math.floor(Math.random() * 2000000000) + 1), description, periodType: periodType || 'monthly', dateFrom: dateFrom || '', dateTo: dateTo || '', syncedAt: '' },
    });
    res.json({ localPeriod: period });
  } catch (e: unknown) { res.status(500).json({ error: e instanceof Error ? e.message : 'Create failed' }); }
});

// ─── PATCH /api/local-periods/:id ────────────────────────────────────────────
router.patch('/:id', async (req: Request, res: Response) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: 'Invalid ID' }); return; }
  const { description, periodType, dateFrom, dateTo } = req.body;
  try {
    const period = await prisma.localPeriod.update({
      where: { id },
      data: {
        ...(description !== undefined && { description }),
        ...(periodType  !== undefined && { periodType }),
        ...(dateFrom    !== undefined && { dateFrom }),
        ...(dateTo      !== undefined && { dateTo }),
      },
    });
    res.json({ localPeriod: period });
  } catch { res.status(404).json({ error: 'Local period not found' }); }
});

// ─── DELETE /api/local-periods/:id ───────────────────────────────────────────
router.delete('/:id', async (req: Request, res: Response) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: 'Invalid ID' }); return; }
  try {
    await prisma.receipt.updateMany({ where: { localId: id }, data: { localId: null, status: 'unassigned' } });
    await prisma.localPeriod.delete({ where: { id } });
    res.json({ success: true });
  } catch { res.status(404).json({ error: 'Local period not found' }); }
});

export default router;
