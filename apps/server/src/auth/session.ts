import type { Request, Response, NextFunction } from 'express';
import { and, eq, gt } from 'drizzle-orm';
import { db } from '../db/client';
import { authSessions, users } from '../db/schema';
import { config } from '../config';
import { randomToken, sha256 } from './crypto';

export const COOKIE = 'st_session';

export type SessionUser = typeof users.$inferSelect;

declare module 'express-serve-static-core' {
  interface Request {
    user?: SessionUser;
    sessionId?: string;
  }
}

function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return undefined;
}

function cookieAttrs(req: Request, maxAgeSeconds: number): string {
  const secure = config.isProd || req.secure ? '; Secure' : '';
  return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
}

export async function createSession(req: Request, res: Response, userId: string) {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + config.sessionDays * 86_400_000);
  await db.insert(authSessions).values({ userId, tokenHash: sha256(token), expiresAt });
  res.setHeader(
    'Set-Cookie',
    `${COOKIE}=${encodeURIComponent(token)}; ${cookieAttrs(req, config.sessionDays * 86_400)}`,
  );
}

export async function destroySession(req: Request, res: Response) {
  const token = readCookie(req, COOKIE);
  if (token) await db.delete(authSessions).where(eq(authSessions.tokenHash, sha256(token)));
  res.setHeader('Set-Cookie', `${COOKIE}=; ${cookieAttrs(req, 0)}`);
}

/** Attaches req.user when a valid session cookie is present. Never blocks. */
export async function loadUser(req: Request, _res: Response, next: NextFunction) {
  const token = readCookie(req, COOKIE);
  if (!token) return next();
  try {
    const rows = await db
      .select({ user: users, sessionId: authSessions.id })
      .from(authSessions)
      .innerJoin(users, eq(users.id, authSessions.userId))
      .where(and(eq(authSessions.tokenHash, sha256(token)), gt(authSessions.expiresAt, new Date())))
      .limit(1);
    if (rows[0]) {
      req.user = rows[0].user;
      req.sessionId = rows[0].sessionId;
    }
  } catch (err) {
    console.error('[auth] session lookup failed:', (err as Error).message);
  }
  next();
}

export function requireUser(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: 'not_signed_in' });
  next();
}
