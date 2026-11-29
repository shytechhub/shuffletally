import type { GameEvent } from '@shuffletally/shared';

/**
 * Playing time of a game: from start until now (or the end), minus paused stretches.
 * Pause/resume/end come from the event log (with their timestamps).
 */
export function playedMs(
  startedAt: string,
  events: Pick<GameEvent, 'type' | 'createdAt'>[],
  endedAt: string | null,
  now: number,
) {
  let total = 0;
  let runningSince: number | null = Date.parse(startedAt);
  for (const e of events) {
    const at = e.createdAt ? Date.parse(e.createdAt) : now;
    if ((e.type === 'pause' || e.type === 'end') && runningSince !== null) {
      total += Math.max(0, at - runningSince);
      runningSince = null;
    } else if (e.type === 'resume' && runningSince === null) {
      runningSince = at;
    }
  }
  if (runningSince !== null)
    total += Math.max(0, (endedAt ? Date.parse(endedAt) : now) - runningSince);
  return total;
}

/** 4521000 → "1:15:21" (ticking clock) */
export function clock(ms: number) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(h ? 2 : 1, '0');
  return `${h ? `${h}:` : ''}${mm}:${String(sec).padStart(2, '0')}`;
}

/** 4521000 → "1h 15m", 600000 → "10m" */
export function duration(ms: number) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m === 0) return '< 1m';
  const h = Math.floor(m / 60);
  return h ? `${h}h ${m % 60}m` : `${m}m`;
}

export const timeOfDay = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
