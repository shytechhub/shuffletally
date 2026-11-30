import type { Server, IncomingMessage } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { and, eq } from 'drizzle-orm';
import { db } from './db/client';
import { groupMembers, sessions } from './db/schema';
import { COOKIE, cookieFromHeader, userFromToken } from './auth/session';

/**
 * Live updates for a game page: every phone watching a game opens
 * ws(s)://host/api/live?game=<id>. When anything changes the server sends
 * {type:'changed'} and the phones re-load; it also sends {type:'viewers', count}.
 * Only signed-in members of the game's group can connect.
 */
const rooms = new Map<string, Set<WebSocket>>();

function send(ws: WebSocket, msg: unknown) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

function broadcastViewers(gameId: string) {
  const room = rooms.get(gameId);
  if (!room) return;
  for (const ws of room) send(ws, { type: 'viewers', count: room.size });
}

/** Tell everyone watching this game that it changed. */
export function notifyGame(gameId: string) {
  const room = rooms.get(gameId);
  if (!room) return;
  for (const ws of room) send(ws, { type: 'changed' });
}

async function authorize(req: IncomingMessage): Promise<string | null> {
  const url = new URL(req.url ?? '', 'http://x');
  const gameId = url.searchParams.get('game') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(gameId)) return null;
  const user = await userFromToken(cookieFromHeader(req.headers.cookie, COOKIE));
  if (!user) return null;
  const [s] = await db
    .select({ groupId: sessions.groupId })
    .from(sessions)
    .where(eq(sessions.id, gameId))
    .limit(1);
  if (!s) return null;
  const [m] = await db
    .select({ role: groupMembers.role })
    .from(groupMembers)
    .where(and(eq(groupMembers.groupId, s.groupId), eq(groupMembers.userId, user.id)))
    .limit(1);
  return m ? gameId : null;
}

export function attachLive(server: Server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  server.on('upgrade', (req, socket, head) => {
    if (!req.url?.startsWith('/api/live')) return; // let other upgrade handlers (Vite HMR) be
    authorize(req)
      .then((gameId) => {
        if (!gameId) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }
        wss.handleUpgrade(req, socket, head, (ws) => {
          const room = rooms.get(gameId) ?? new Set<WebSocket>();
          rooms.set(gameId, room);
          room.add(ws);
          broadcastViewers(gameId);
          const ping = setInterval(() => ws.readyState === ws.OPEN && ws.ping(), 25_000);
          ws.on('close', () => {
            clearInterval(ping);
            room.delete(ws);
            if (!room.size) rooms.delete(gameId);
            else broadcastViewers(gameId);
          });
          ws.on('message', () => undefined); // clients don't send anything meaningful
        });
      })
      .catch(() => socket.destroy());
  });
}
