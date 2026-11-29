import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import type { HealthResponse } from '@shuffletally/shared';
import { dbHealthy } from './db/client';

const app = express();
const PORT = Number(process.env.PORT ?? 3001);
const isProd = process.env.NODE_ENV === 'production';

app.use(express.json({ limit: '100kb' }));

app.get('/api/health', async (_req, res) => {
  const body: HealthResponse = { ok: true, db: await dbHealthy(), time: new Date().toISOString() };
  res.json(body);
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'not_found' });
});

// Serve the built web app (production / Replit deploy).
const webDist = path.resolve(process.cwd(), '../web/dist');
const webDistFromRoot = path.resolve(process.cwd(), 'apps/web/dist');
const staticDir = [webDist, webDistFromRoot].find((d) => fs.existsSync(path.join(d, 'index.html')));
if (staticDir) {
  app.use(express.static(staticDir, { index: false, maxAge: isProd ? '1h' : 0 }));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(staticDir, 'index.html')));
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[server] listening on :${PORT}${staticDir ? ` (serving ${staticDir})` : ''}`);
});
