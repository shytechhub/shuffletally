/**
 * Rummy scoring engine (13-card and 7-card) — pure functions shared by server and web.
 * See project doc 01-rules-scoring-settlement.
 *
 * Money-like values are integers in MINOR units of the game's currency (cents, paise…).
 * For currency 'PTS' (points only) one minor unit = one point.
 * History is an append-only event list; state is always recomputed from it.
 */

export type RummyGame = 'rummy13' | 'rummy7';
export type RummyVariant = 'points' | 'pool' | 'deals';

export interface RummyRules {
  game: RummyGame;
  variant: RummyVariant;
  /** Penalty for dropping before drawing. */
  drop: number;
  /** Penalty for dropping after drawing. */
  middleDrop: number;
  /** Maximum penalty in one round (also used for a wrong show). */
  fullCount: number;
  /** pool: a player is out once their total reaches this. */
  poolLimit: number;
  /** pool: may an eliminated player buy back in (while ≥ 3 players are still in)? */
  allowRejoin: boolean;
  /** pool: entry per player (and per rejoin), minor units. */
  entry: number;
  /** points / deals: value of one point, minor units. */
  pointValue: number;
  /** deals: number of deals in the game. */
  deals: number;
}

export const RUMMY_VARIANTS: Record<RummyGame, RummyVariant[]> = {
  rummy13: ['points', 'pool', 'deals'],
  rummy7: ['points', 'pool'],
};

export const PLAYER_LIMITS: Record<RummyGame, { min: number; max: number }> = {
  rummy13: { min: 2, max: 8 },
  rummy7: { min: 2, max: 6 },
};

export function defaultRules(game: RummyGame, variant: RummyVariant): RummyRules {
  const base =
    game === 'rummy13'
      ? { drop: 20, middleDrop: 40, fullCount: 80, poolLimit: 201 }
      : { drop: 10, middleDrop: 20, fullCount: 40, poolLimit: 101 };
  return {
    game,
    variant,
    ...base,
    allowRejoin: true,
    entry: 1000, // e.g. $10.00 / ₹10.00 — the group edits it
    pointValue: 10, // e.g. $0.10 per point
    deals: 2,
  };
}

/** Clamp/validate rules coming from a client. Returns null if unusable. */
export function sanitizeRules(
  input: unknown,
  game: RummyGame,
  variant: RummyVariant,
): RummyRules | null {
  if (!RUMMY_VARIANTS[game]?.includes(variant)) return null;
  const d = defaultRules(game, variant);
  const r = (input ?? {}) as Partial<Record<keyof RummyRules, unknown>>;
  const int = (v: unknown, fallback: number, min: number, max: number) => {
    const n = v === undefined || v === null || v === '' ? fallback : Number(v);
    return Number.isInteger(n) && n >= min && n <= max ? n : NaN;
  };
  const rules: RummyRules = {
    game,
    variant,
    drop: int(r.drop, d.drop, 0, 1000),
    middleDrop: int(r.middleDrop, d.middleDrop, 0, 1000),
    fullCount: int(r.fullCount, d.fullCount, 1, 1000),
    poolLimit: int(r.poolLimit, d.poolLimit, 21, 10_000),
    allowRejoin: r.allowRejoin === undefined ? d.allowRejoin : Boolean(r.allowRejoin),
    entry: int(r.entry, d.entry, 0, 100_000_000),
    pointValue: int(r.pointValue, d.pointValue, 0, 10_000_000),
    deals: int(r.deals, d.deals, 1, 50),
  };
  return Object.values(rules).some((v) => typeof v === 'number' && Number.isNaN(v)) ? null : rules;
}

// ---- events ---------------------------------------------------------------

export interface RoundPayload {
  winnerId: string;
  /** Penalty points for every player in the round except the winner. */
  points: Record<string, number>;
}
export interface VoidPayload {
  eventId: string;
  reason?: string;
}
export interface RejoinPayload {
  playerId: string;
}

export type GameEvent =
  | { id: string; type: 'round'; payload: RoundPayload; createdAt?: string; userId?: string | null }
  | { id: string; type: 'void'; payload: VoidPayload; createdAt?: string; userId?: string | null }
  | {
      id: string;
      type: 'rejoin';
      payload: RejoinPayload;
      createdAt?: string;
      userId?: string | null;
    }
  | {
      id: string;
      type: 'end';
      payload: Record<string, never>;
      createdAt?: string;
      userId?: string | null;
    }
  | {
      /** Pause / resume a game. No effect on scores. */
      id: string;
      type: 'pause' | 'resume';
      payload: Record<string, never>;
      createdAt?: string;
      userId?: string | null;
    };

export interface RoundRow {
  eventId: string;
  number: number;
  winnerId: string;
  points: Record<string, number>;
  /** Running totals after this round. */
  totals: Record<string, number>;
}

export interface RummyState {
  rounds: RoundRow[];
  totals: Record<string, number>;
  /** pool: players still in. Other variants: everyone. */
  active: string[];
  out: string[];
  /** pool: entries paid per player (1 + rejoins). */
  entries: Record<string, number>;
  /** pool: score a player would come back with if they rejoin now (null = not allowed). */
  rejoinScore: number | null;
  finished: boolean;
  /** Set when the game ended with one clear winner. */
  winnerId: string | null;
  /** Net result per player in minor units; always sums to 0. Only meaningful once finished. */
  nets: Record<string, number>;
  pot: number;
}

/** Returns an error code if a round is not valid for the current state, else null. */
export function validateRound(
  rules: RummyRules,
  playerIds: string[],
  state: RummyState,
  round: RoundPayload,
): string | null {
  if (state.finished) return 'game_finished';
  const inRound = rules.variant === 'pool' ? state.active : playerIds;
  if (!inRound.includes(round.winnerId)) return 'invalid_winner';
  for (const pid of inRound) {
    if (pid === round.winnerId) continue;
    const pts = round.points?.[pid];
    if (!Number.isInteger(pts) || pts < 0 || pts > rules.fullCount) return 'invalid_points';
  }
  for (const pid of Object.keys(round.points ?? {})) {
    if (!inRound.includes(pid) || pid === round.winnerId) return 'invalid_points';
  }
  return null;
}

/** Recompute the whole game from its events. */
export function computeRummy(
  rules: RummyRules,
  playerIds: string[],
  events: GameEvent[],
): RummyState {
  const voided = new Set(
    events.filter((e) => e.type === 'void').map((e) => (e.payload as VoidPayload).eventId),
  );
  const totals: Record<string, number> = Object.fromEntries(playerIds.map((p) => [p, 0]));
  const entries: Record<string, number> = Object.fromEntries(playerIds.map((p) => [p, 1]));
  const roundNet: Record<string, number> = Object.fromEntries(playerIds.map((p) => [p, 0]));
  const out = new Set<string>();
  const rounds: RoundRow[] = [];
  let ended = false;

  const activeNow = () => playerIds.filter((p) => !out.has(p));
  const rejoinAllowed = () =>
    rules.variant === 'pool' && rules.allowRejoin && activeNow().length >= 3;

  for (const e of events) {
    if (voided.has(e.id) || ended) continue;
    if (e.type === 'end') {
      ended = true;
      continue;
    }
    if (e.type === 'rejoin') {
      const pid = e.payload.playerId;
      if (!out.has(pid) || !rejoinAllowed()) continue;
      const top = Math.max(...activeNow().map((p) => totals[p]));
      totals[pid] = top + 1;
      entries[pid] += 1;
      out.delete(pid);
      continue;
    }
    if (e.type !== 'round') continue;
    const { winnerId, points } = e.payload;
    const inRound = rules.variant === 'pool' ? activeNow() : playerIds;
    if (!inRound.includes(winnerId)) continue;
    let won = 0;
    for (const pid of inRound) {
      if (pid === winnerId) continue;
      const pts = Math.min(Math.max(0, Math.round(points[pid] ?? 0)), rules.fullCount);
      totals[pid] += pts;
      roundNet[pid] -= pts;
      won += pts;
    }
    roundNet[winnerId] += won;
    rounds.push({
      eventId: e.id,
      number: rounds.length + 1,
      winnerId,
      points: { ...points, [winnerId]: 0 },
      totals: { ...totals },
    });
    if (rules.variant === 'pool') {
      for (const pid of activeNow()) if (totals[pid] >= rules.poolLimit) out.add(pid);
    }
    if (rules.variant === 'deals' && rounds.length >= rules.deals) ended = true;
    if (rules.variant === 'pool' && activeNow().length <= 1) ended = true;
  }

  const active = activeNow();
  const pot =
    rules.variant === 'pool' ? Object.values(entries).reduce((a, b) => a + b, 0) * rules.entry : 0;
  const nets: Record<string, number> = Object.fromEntries(playerIds.map((p) => [p, 0]));
  let winnerId: string | null = null;

  if (rules.variant === 'pool') {
    // Everyone has paid their entries; the pot goes to the last player standing,
    // or is shared equally by the players still in if the game was ended early.
    for (const pid of playerIds) nets[pid] = -entries[pid] * rules.entry;
    const share = active.length ? splitEvenly(pot, active) : {};
    for (const pid of active) nets[pid] += share[pid];
    if (active.length === 1) winnerId = active[0];
  } else {
    for (const pid of playerIds) nets[pid] = roundNet[pid] * rules.pointValue;
    if (rounds.length) {
      // Lowest penalty total wins (deals = most chips kept).
      const best = Math.min(...playerIds.map((p) => totals[p]));
      const leaders = playerIds.filter((p) => totals[p] === best);
      winnerId = leaders.length === 1 ? leaders[0] : null;
    }
  }

  return {
    rounds,
    totals,
    active,
    out: playerIds.filter((p) => out.has(p)),
    entries,
    rejoinScore: rejoinAllowed() && out.size ? Math.max(...active.map((p) => totals[p])) + 1 : null,
    finished: ended,
    winnerId: ended ? winnerId : null,
    nets,
    pot,
  };
}

/** Split an integer amount as evenly as possible; leftover units go to the first players. */
export function splitEvenly(amount: number, ids: string[]): Record<string, number> {
  const base = Math.floor(amount / ids.length);
  let rest = amount - base * ids.length;
  return Object.fromEntries(
    ids.map((id) => {
      const extra = rest > 0 ? 1 : 0;
      rest -= extra;
      return [id, base + extra];
    }),
  );
}

/** Penalty points left before a player is out of a pool game. */
export const pointsToGo = (rules: RummyRules, total: number) =>
  Math.max(0, rules.poolLimit - total);
/** How many more first-drops a player can afford before being out. */
export const dropsLeft = (rules: RummyRules, total: number) =>
  rules.drop > 0 ? Math.max(0, Math.floor((rules.poolLimit - 1 - total) / rules.drop)) : 0;
