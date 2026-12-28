import { Router, Request, Response } from 'express';
import multer from 'multer';
import prisma from '../db';
import { parseReceiptText } from '../utils/receiptParser';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 }, // 20 MB
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf'];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only JPG, PNG, WebP, and PDF files are allowed'));
    }
  },
});

const DEFAULT_OCR_KEY = 'K84881055288957';

// POST /api/import — upload a file, OCR it, parse, save to DB, return receipt
router.post('/', upload.single('file'), async (req: Request, res: Response) => {
  if (!req.file) {
    res.status(400).json({ error: 'No file uploaded' });
    return;
  }

  const apiKey =
    (req.headers['x-ocr-key'] as string) ||
    process.env.OCR_SPACE_API_KEY ||
    DEFAULT_OCR_KEY;

  const mimeType = req.file.mimetype;
  const base64 = req.file.buffer.toString('base64');
  const dataUri = `data:${mimeType};base64,${base64}`;

  try {
    // Call OCR.space
    const form = new FormData();
    form.append('apikey', apiKey);
    form.append('base64Image', dataUri);
    form.append('language', 'eng');
    form.append('isOverlayRequired', 'false');
    form.append('detectOrientation', 'true');
    form.append('scale', 'true');
    form.append('OCREngine', '2');

    const ocrRes = await fetch('https://api.ocr.space/parse/image', {
      method: 'POST',
      body: form,
    });

    if (!ocrRes.ok) {
      const errText = await ocrRes.text().catch(() => ocrRes.statusText);
      res.status(502).json({ error: `OCR.space API error ${ocrRes.status}: ${errText}` });
      return;
    }

    const ocrData = await ocrRes.json() as {
      IsErroredOnOcr: boolean;
      ErrorMessage?: string[];
      ErrorDetails?: string;
      ParsedResults?: { ParsedText: string }[];
    };

    if (ocrData.IsErroredOnOcr) {
      const msg = ocrData.ErrorMessage?.[0] ?? ocrData.ErrorDetails ?? 'OCR failed';
      res.status(422).json({ error: msg });
      return;
    }

    const ocrText = (ocrData.ParsedResults ?? [])
      .map(r => r.ParsedText)
      .join('\n')
      .trim();

    if (!ocrText) {
      res.status(422).json({ error: 'No text detected in file' });
      return;
    }

    // Parse OCR text into structured receipt fields
    const parsed = parseReceiptText(ocrText);

    // Check for duplicate: same date + merchant (case-insensitive) + amount + currency
    const duplicate = await prisma.receipt.findFirst({
      where: {
        date:         parsed.date,
        merchantName: { equals: parsed.merchantName, mode: 'insensitive' },
        amount:       parsed.amount,
        currency:     parsed.currency,
      },
      orderBy: { syncedAt: 'desc' },
    });

    // Generate a unique negative sourceId to distinguish web-imported receipts
    const minResult = await prisma.receipt.aggregate({ _min: { sourceId: true } });
    const newSourceId = Math.min((minResult._min.sourceId ?? 0) - 1, -1);

    // Store image/PDF as base64 data URI so it's viewable in receipt detail
    const storedImageUrl = dataUri;

    const now = new Date().toISOString();
    const receipt = await prisma.receipt.create({
      data: {
        sourceId:        newSourceId,
        date:            parsed.date,
        merchantName:    parsed.merchantName,
        description:     parsed.description,
        amount:          parsed.amount,
        currency:        parsed.currency,
        rawOcrText:      ocrText,
        imageUri:        storedImageUrl,
        cloudinaryUrl:   storedImageUrl,
        ocrHash:         '',
        status:          'unassigned',
        syncedAt:        now,
        deviceCreatedAt: now,
      },
    });

    res.json({ receipt, ocrText, duplicate: duplicate ?? null });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('Import error:', msg);
    res.status(500).json({ error: msg });
  }
});

export default router;
