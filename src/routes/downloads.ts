import { Router, Request, Response } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import express from 'express';

const router = Router();

const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, '..', '..', 'data');

const DOWNLOADS_DIR = path.join(DATA_DIR, 'downloads');
fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, DOWNLOADS_DIR),
  filename: (_req, file, cb) => cb(null, file.originalname),
});

const upload = multer({
  storage,
  limits: { fileSize: 200 * 1024 * 1024 }, // 200 MB
  fileFilter: (_req, file, cb) => {
    if (file.originalname.endsWith('.apk')) {
      cb(null, true);
    } else {
      cb(new Error('Only .apk files are allowed'));
    }
  },
});

// POST /api/downloads/upload
router.post('/upload', upload.single('apk'), (req: Request, res: Response) => {
  if (!req.file) {
    res.status(400).json({ error: 'No file uploaded' });
    return;
  }
  // Use X-Forwarded-Proto when behind a reverse proxy (e.g. Railway)
  const proto = req.get('x-forwarded-proto') || req.protocol;
  const downloadUrl = `${proto}://${req.get('host')}/downloads/${req.file.filename}`;
  res.json({ success: true, filename: req.file.filename, downloadUrl });
});

// Chunked upload — each chunk is small enough to pass Railway's proxy limit
const chunkUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB per chunk
});

// POST /api/downloads/upload-chunk
router.post('/upload-chunk', chunkUpload.single('chunk'), (req: Request, res: Response) => {
  const { filename, chunkIndex, totalChunks } = req.body as {
    filename: string; chunkIndex: string; totalChunks: string;
  };
  if (!req.file || !filename || chunkIndex === undefined || !totalChunks) {
    res.status(400).json({ error: 'Missing required fields' });
    return;
  }
  const tmpDir = path.join(DOWNLOADS_DIR, '_tmp');
  fs.mkdirSync(tmpDir, { recursive: true });
  fs.writeFileSync(path.join(tmpDir, `${filename}.part${chunkIndex}`), req.file.buffer);
  res.json({ success: true, chunkIndex: Number(chunkIndex) });
});

// POST /api/downloads/upload-complete
router.post('/upload-complete', express.json(), (req: Request, res: Response) => {
  const { filename, totalChunks } = req.body as { filename: string; totalChunks: number };
  if (!filename || !totalChunks) {
    res.status(400).json({ error: 'Missing filename or totalChunks' });
    return;
  }
  const tmpDir = path.join(DOWNLOADS_DIR, '_tmp');
  const finalPath = path.join(DOWNLOADS_DIR, filename);
  const writeStream = fs.createWriteStream(finalPath);
  for (let i = 0; i < totalChunks; i++) {
    const chunkPath = path.join(tmpDir, `${filename}.part${i}`);
    writeStream.write(fs.readFileSync(chunkPath));
    fs.unlinkSync(chunkPath);
  }
  writeStream.end(() => {
    const proto = req.get('x-forwarded-proto') || req.protocol;
    const downloadUrl = `${proto}://${req.get('host')}/downloads/${filename}`;
    res.json({ success: true, filename, downloadUrl });
  });
});

// GET /api/downloads/list
router.get('/list', (_req: Request, res: Response) => {
  const files = fs.existsSync(DOWNLOADS_DIR)
    ? fs.readdirSync(DOWNLOADS_DIR).filter(f => f.endsWith('.apk'))
    : [];
  res.json({ files });
});

export default router;
