import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import type { HealthResponse } from '@shuffletally/shared';
import { dbHealthy } from './db/client';
import { config } from './config';
import { authRouter } from './auth/routes';
import { groupsRouter } from './groups/routes';
import { membersRouter } from './groups/members';
import { gamesRouter } from './games/routes';
import { attachLive } from './live';
import { notificationsRouter } from './notifications';
import { invitePreviewRouter } from './invitePreview';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { db, pool } from './db/client';
import { loadUser, requireJson } from './auth/session';

const app = express();
const PORT = config.port;
const isProd = config.isProd;

app.set('trust proxy', 1);
app.use(express.json({ limit: '100kb' }));
const webDist = path.resolve(process.cwd(), '../web/dist');
const webDistFromRoot = path.resolve(process.cwd(), 'apps/web/dist');
const staticDir = [webDist, webDistFromRoot].find((d) => fs.existsSync(path.join(d, 'index.html')));

// Public: invite link previews (chat apps fetch these without signing in).
app.use(invitePreviewRouter(staticDir));
/**
 * Production starts listening at once (so the host's health check on "/" passes) and applies
 * database migrations right after; API calls wait for them. Set MIGRATE_ON_START=1 to enable.
 */
let ready: Promise<void> = Promise.resolve();
app.use('/api', (_req, _res, next) => {
  // Wait for startup migrations; if they failed, keep serving with the schema as it is
  // (the error is in the log) rather than locking everyone out.
  ready.then(
    () => next(),
    () => next(),
  );
});
app.use('/api', requireJson, loadUser);

app.get('/api/health', async (_req, res) => {
  const body: HealthResponse = { ok: true, db: await dbHealthy(), time: new Date().toISOString() };
  res.json(body);
});

app.use('/api/auth', authRouter);
app.use('/api/groups', membersRouter, groupsRouter);
app.use('/api/notifications', notificationsRouter);
app.use('/api', gamesRouter);

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'not_found' });
});

// Any unexpected error → short JSON for the browser, full details only in the server log.
app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (res.headersSent) return next(err);
  console.error(`[server] ${req.method} ${req.path} failed:`, err);
  res.status(500).json({ error: 'server_error' });
});

// Serve the built web app (production / Replit deploy).
if (staticDir) {
  app.use(express.static(staticDir, { index: false, maxAge: isProd ? '1h' : 0 }));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(staticDir, 'index.html')));
}

if (process.env.MIGRATE_ON_START === '1') {
  ready = (async () => {
    // Diagnostics: what the database says has been applied.
    try {
      const r = await pool.query(
        `select count(*)::int as n, max(created_at) as last from drizzle.__drizzle_migrations`,
      );
      console.log(
        `[migrate] database has ${r.rows[0].n} migrations on record (last ${r.rows[0].last})`,
      );
    } catch {
      const t = await pool
        .query(
          `select count(*)::int as n from information_schema.tables where table_schema = 'public'`,
        )
        .catch(() => null);
      console.warn(
        `[migrate] no migration record (drizzle.__drizzle_migrations missing); public tables: ${t?.rows[0]?.n ?? '?'}`,
      );
    }
    await migrate(db, { migrationsFolder: path.resolve(process.cwd(), 'drizzle') });
    console.log('[migrate] done');
  })().catch((err) => {
    const e = err as { message?: string; cause?: { message?: string; code?: string } };
    console.error(
      `[migrate] FAILED, app keeps running on the current schema. ${e.cause?.code ?? ''} ${e.cause?.message ?? e.message ?? err}`,
    );
    throw err;
  });
  ready.catch(() => undefined);
}
const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`[server] listening on :${PORT}${staticDir ? ` (serving ${staticDir})` : ''}`);
});
attachLive(server);
