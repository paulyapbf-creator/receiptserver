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

export default router;
