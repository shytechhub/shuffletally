import type { GameEvent } from '@shuffletally/shared';
import { api, ApiError } from './api';

/**
 * Offline-first event queue (doc 01/08). Every event gets a clientId on this device; it is
 * saved locally first, shown immediately, and sent when online. The server ignores repeats,
 * so re-sending after a lost connection is always safe.
 */
export interface PendingEvent {
  clientId: string;
  type: GameEvent['type'] | 'buyin' | 'cashout' | 'hand';
  payload: Record<string, unknown>;
  createdAt: string;
}

const KEY = (gameId: string) => `st.outbox.${gameId}`;

export function deviceId(): string {
  try {
    let id = localStorage.getItem('st.device');
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem('st.device', id);
    }
    return id;
  } catch {
    return 'no-storage';
  }
}

export function pending(gameId: string): PendingEvent[] {
  try {
    return JSON.parse(localStorage.getItem(KEY(gameId)) ?? '[]') as PendingEvent[];
  } catch {
    return [];
  }
}

function save(gameId: string, list: PendingEvent[]) {
  try {
    if (list.length) localStorage.setItem(KEY(gameId), JSON.stringify(list));
    else localStorage.removeItem(KEY(gameId));
  } catch {
    /* storage unavailable: events are only in memory until sent */
  }
}

export function enqueue(
  gameId: string,
  type: PendingEvent['type'],
  payload: Record<string, unknown>,
) {
  const ev: PendingEvent = {
    clientId: crypto.randomUUID(),
    type,
    payload,
    createdAt: new Date().toISOString(),
  };
  save(gameId, [...pending(gameId), ev]);
  return ev;
}

export interface FlushResult {
  sent: number;
  rejected: { event: PendingEvent; error: string }[];
  offline: boolean;
}

/** Send queued events in order. Stops at the first network failure (keeps the rest queued). */
export async function flush(gameId: string): Promise<FlushResult> {
  const result: FlushResult = { sent: 0, rejected: [], offline: false };
  let queue = pending(gameId);
  while (queue.length) {
    const ev = queue[0];
    try {
      await api(`/games/${gameId}/events`, {
        clientId: ev.clientId,
        deviceId: deviceId(),
        type: ev.type,
        payload: ev.payload,
      });
      result.sent++;
    } catch (err) {
      if (!(err instanceof ApiError) || err.status >= 500 || err.code === 'network') {
        result.offline = true;
        break;
      }
      // The server refused it (e.g. game already finished) — drop it and tell the user.
      result.rejected.push({ event: ev, error: err.code });
    }
    queue = queue.slice(1);
    save(gameId, queue);
  }
  return result;
}

/** Pending events in the shape the scoring engine expects (shown before the server has them). */
export const asGameEvents = (list: PendingEvent[]) =>
  list.map(
    (p) =>
      ({ id: p.clientId, type: p.type, payload: p.payload, createdAt: p.createdAt }) as GameEvent,
  );

/** Remove a queued event that was never sent (e.g. undoing a round entered offline). */
export function dropPending(gameId: string, clientId: string) {
  save(
    gameId,
    pending(gameId).filter((p) => p.clientId !== clientId),
  );
}
