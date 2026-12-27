import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'path';

import receiptsRouter from './routes/receipts';
import tripsRouter from './routes/trips';
import localPeriodsRouter from './routes/localPeriods';
import versionRouter from './routes/version';
import statsRouter from './routes/stats';
import downloadsRouter from './routes/downloads';
import importRouter from './routes/import';
import { addClient, removeClient } from './sseClients';

const app = express();
const PORT = Number(process.env.PORT) || 3001;

app.use(cors());
app.use(express.json({ limit: '50mb' }));

// ─── SSE: real-time sync notifications ───────────────────────────────────────
app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();
  res.write('event: connected\ndata: {}\n\n');
  addClient(res);
  req.on('close', () => removeClient(res));
});

// ─── API Routes ───────────────────────────────────────────────────────────────
app.use('/api/receipts',      receiptsRouter);
app.use('/api/import',        importRouter);
app.use('/api/trips',         tripsRouter);
app.use('/api/local-periods', localPeriodsRouter);
app.use('/api/version',       versionRouter);
app.use('/api/stats',         statsRouter);
app.use('/api/downloads',     downloadsRouter);

// ─── Serve uploaded APKs ──────────────────────────────────────────────────────
const dataDir = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, '..', 'data');
app.use('/downloads', express.static(path.join(dataDir, 'downloads')));

// ─── Serve React frontend ─────────────────────────────────────────────────────
const clientDist = path.join(__dirname, '..', 'client', 'dist');
app.use(express.static(clientDist));
app.get('*', (_req, res) => {
  res.sendFile(path.join(clientDist, 'index.html'));
});

app.listen(PORT, () => {
  console.log(`ScanReceipt server running on http://localhost:${PORT}`);
});
