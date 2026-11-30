import { activeEvents, intIn, type AnyEvent, type BaseState, type Engine } from './types';

/**
 * 21-card Rummy (Indian, points). Each round: a winner, penalty points for everyone else
 * (drop / middle drop / unmatched cards up to full count), and optional value-card and marriage
 * points: a holder collects them from every other player who didn't drop. Lower penalty is better;
 * money = points × point value. Amounts are integer minor units.
 */
export interface Rummy21Rules {
  game: 'rummy21';
  variant: 'points';
  drop: number;
  middleDrop: number;
  fullCount: number;
  /** Money per point, minor units. */
  pointValue: number;
}

export interface Rummy21Round {
  eventId: string;
  number: number;
  winnerId: string;
  points: Record<string, number>;
  dropped: string[];
  bonus: Record<string, number>;
}

export interface Rummy21State extends BaseState {
  /** Penalty points so far (lower is better). */
  totals: Record<string, number>;
  /** Value / marriage points collected so far. */
  bonusTotals: Record<string, number>;
  rounds: Rummy21Round[];
}

/** Quick picks for value cards and marriages (doc: value cards 10/30/50, marriages 100/300/500). */
export const RUMMY21_BONUS_PRESETS = [10, 30, 50, 100, 300, 500];

export const rummy21: Engine<Rummy21Rules, Rummy21State> = {
  game: 'rummy21',
  variants: ['points'],
  players: { min: 2, max: 5 },
  scoreEvents: ['round'],
  defaults: () => ({
    game: 'rummy21',
    variant: 'points',
    drop: 30,
    middleDrop: 70,
    fullCount: 120,
    pointValue: 10,
  }),
  sanitize(input, variant) {
    if (variant !== 'points') return null;
    const r = (input ?? {}) as Partial<Rummy21Rules>;
    const d = rummy21.defaults('points');
    const num = (v: unknown, def: number, max: number) => (v === undefined ? def : Number(v));
    const out: Rummy21Rules = {
      game: 'rummy21',
      variant: 'points',
      drop: num(r.drop, d.drop, 1000),
      middleDrop: num(r.middleDrop, d.middleDrop, 1000),
      fullCount: num(r.fullCount, d.fullCount, 1000),
      pointValue: num(r.pointValue, d.pointValue, 1_000_000),
    };
    if (![out.drop, out.middleDrop, out.fullCount].every((x) => intIn(x, 0, 1000))) return null;
    if (!intIn(out.pointValue, 0, 1_000_000)) return null;
    if (out.drop > out.fullCount || out.middleDrop > out.fullCount) return null;
    return out;
  },
  compute(rules, ids, events: AnyEvent[]) {
    const { list, ended } = activeEvents(events);
    const totals = Object.fromEntries(ids.map((p) => [p, 0]));
    const bonusTotals = Object.fromEntries(ids.map((p) => [p, 0]));
    const nets = Object.fromEntries(ids.map((p) => [p, 0]));
    const rounds: Rummy21Round[] = [];
    for (const e of list) {
      if (e.type !== 'round') continue;
      const winnerId = String(e.payload.winnerId);
      const points = (e.payload.points ?? {}) as Record<string, number>;
      const dropped = ((e.payload.dropped ?? []) as string[]).filter((p) => ids.includes(p));
      const bonus = (e.payload.bonus ?? {}) as Record<string, number>;
      for (const [pid, pts] of Object.entries(points)) {
        if (!ids.includes(pid) || pid === winnerId) continue;
        totals[pid] += pts;
        nets[pid] -= pts * rules.pointValue;
        nets[winnerId] += pts * rules.pointValue;
      }
      const inRound = ids.filter((p) => !dropped.includes(p));
      for (const [holder, b] of Object.entries(bonus)) {
        if (!b || !inRound.includes(holder)) continue;
        bonusTotals[holder] += b;
        for (const q of inRound) {
          if (q === holder) continue;
          nets[q] -= b * rules.pointValue;
          nets[holder] += b * rules.pointValue;
        }
      }
      rounds.push({ eventId: e.id, number: rounds.length + 1, winnerId, points, dropped, bonus });
    }
    const best = Math.max(...ids.map((p) => nets[p]));
    const top = ids.filter((p) => nets[p] === best);
    return {
      finished: ended,
      winnerId: ended && rounds.length && top.length === 1 ? top[0] : null,
      nets,
      totals,
      bonusTotals,
      rounds,
    };
  },
  validate(rules, ids, state, type, payload) {
    if (state.finished) return 'game_finished';
    if (type !== 'round') return 'invalid_event';
    const winnerId = String(payload.winnerId ?? '');
    if (!ids.includes(winnerId)) return 'invalid_player';
    const points = (payload.points ?? {}) as Record<string, unknown>;
    for (const pid of ids) {
      if (pid === winnerId) continue;
      if (!intIn(points[pid], 0, rules.fullCount)) return 'invalid_points';
    }
    const dropped = (payload.dropped ?? []) as unknown[];
    if (!Array.isArray(dropped) || dropped.some((p) => !ids.includes(String(p)) || p === winnerId))
      return 'invalid_player';
    const bonus = (payload.bonus ?? {}) as Record<string, unknown>;
    for (const [pid, b] of Object.entries(bonus)) {
      if (!ids.includes(pid) || dropped.includes(pid)) return 'invalid_player';
      if (!intIn(b, 0, 5000)) return 'invalid_points';
    }
    return null;
  },
};
