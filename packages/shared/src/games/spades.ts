import { splitEvenly } from '../rummy';
import { activeEvents, intIn, type BaseState, type Engine } from './types';

/**
 * Spades — partners (seats 1 & 3 vs 2 & 4). Each hand: everyone bids (0 = nil), then the
 * tricks each player took (13 in total) are entered; the app does the scoring.
 * Team made its bid → 10 × bid + 1 per overtrick (overtricks are "bags"); missed → −10 × bid.
 * Nil: +nilBonus if the player took no tricks, else −nilBonus (their tricks count as bags).
 * Every `bagLimit` bags costs `bagPenalty`. First team to `target` (and ahead) wins.
 * Settle up: the point difference × point value, shared by the two players on each side.
 */
export interface SpadesRules {
  game: 'spades';
  variant: 'partners';
  target: number;
  nilBonus: number;
  bagLimit: number;
  bagPenalty: number;
  pointValue: number;
}

export type Team = 'A' | 'B';

export interface SpadesHand {
  eventId: string;
  number: number;
  bids: Record<string, number>;
  tricks: Record<string, number>;
  teamPoints: Record<Team, number>;
  teamScore: Record<Team, number>;
}

export interface SpadesState extends BaseState {
  teams: Record<Team, string[]>;
  score: Record<Team, number>;
  bags: Record<Team, number>;
  hands: SpadesHand[];
  winningTeam: Team | null;
}

export const teamsOf = (ids: string[]): Record<Team, string[]> => ({
  A: [ids[0], ids[2]],
  B: [ids[1], ids[3]],
});

export function scoreHand(
  rules: SpadesRules,
  players: string[],
  bids: Record<string, number>,
  tricks: Record<string, number>,
): { points: number; bags: number } {
  let points = 0;
  let bags = 0;
  const bidders = players.filter((p) => bids[p] > 0);
  for (const p of players.filter((p) => bids[p] === 0)) {
    if (tricks[p] === 0) points += rules.nilBonus;
    else {
      points -= rules.nilBonus;
      bags += tricks[p];
      points += tricks[p];
    }
  }
  const bid = bidders.reduce((a, p) => a + bids[p], 0);
  const took = bidders.reduce((a, p) => a + tricks[p], 0);
  if (bid > 0) {
    if (took >= bid) {
      points += 10 * bid + (took - bid);
      bags += took - bid;
    } else points -= 10 * bid;
  } else {
    // both nil: any tricks already counted as bags above
  }
  return { points, bags };
}

export const spades: Engine<SpadesRules, SpadesState> = {
  game: 'spades',
  variants: ['partners'],
  players: { min: 4, max: 4 },
  scoreEvents: ['hand'],
  defaults: () => ({
    game: 'spades',
    variant: 'partners',
    target: 500,
    nilBonus: 100,
    bagLimit: 10,
    bagPenalty: 100,
    pointValue: 1,
  }),
  sanitize(input, variant) {
    if (variant !== 'partners') return null;
    const d = spades.defaults('partners');
    const r = (input ?? {}) as Partial<SpadesRules>;
    const v = (k: keyof SpadesRules, min: number, max: number) => {
      const n = r[k] === undefined ? (d[k] as number) : Number(r[k]);
      return intIn(n, min, max) ? n : NaN;
    };
    const out: SpadesRules = {
      game: 'spades',
      variant: 'partners',
      target: v('target', 50, 5000),
      nilBonus: v('nilBonus', 0, 1000),
      bagLimit: v('bagLimit', 1, 100),
      bagPenalty: v('bagPenalty', 0, 1000),
      pointValue: v('pointValue', 0, 10_000_000),
    };
    return Object.values(out).some((x) => typeof x === 'number' && Number.isNaN(x)) ? null : out;
  },
  compute(rules, ids, events) {
    const { list, ended: endedByUser } = activeEvents(events);
    const teams = teamsOf(ids);
    const score: Record<Team, number> = { A: 0, B: 0 };
    const bags: Record<Team, number> = { A: 0, B: 0 };
    const hands: SpadesHand[] = [];
    let ended = endedByUser;
    for (const e of list) {
      if (e.type !== 'hand' || ended) continue;
      const bids = e.payload.bids as Record<string, number>;
      const tricks = e.payload.tricks as Record<string, number>;
      const teamPoints: Record<Team, number> = { A: 0, B: 0 };
      for (const t of ['A', 'B'] as Team[]) {
        const r = scoreHand(rules, teams[t], bids, tricks);
        teamPoints[t] = r.points;
        bags[t] += r.bags;
        while (bags[t] >= rules.bagLimit) {
          bags[t] -= rules.bagLimit;
          teamPoints[t] -= rules.bagPenalty;
        }
        score[t] += teamPoints[t];
      }
      hands.push({
        eventId: e.id,
        number: hands.length + 1,
        bids,
        tricks,
        teamPoints,
        teamScore: { ...score },
      });
      if ((score.A >= rules.target || score.B >= rules.target) && score.A !== score.B) ended = true;
    }
    const winningTeam: Team | null = score.A === score.B ? null : score.A > score.B ? 'A' : 'B';
    const nets: Record<string, number> = Object.fromEntries(ids.map((p) => [p, 0]));
    if (ended && winningTeam) {
      const losing: Team = winningTeam === 'A' ? 'B' : 'A';
      const amount = Math.abs(score.A - score.B) * rules.pointValue;
      const plus = splitEvenly(amount, teams[winningTeam]);
      const minus = splitEvenly(amount, teams[losing]);
      for (const p of teams[winningTeam]) nets[p] += plus[p];
      for (const p of teams[losing]) nets[p] -= minus[p];
    }
    return {
      finished: ended,
      winnerId: null,
      nets,
      teams,
      score,
      bags,
      hands,
      winningTeam: ended ? winningTeam : null,
    };
  },
  validate(_rules, ids, state, type, payload) {
    if (state.finished) return 'game_finished';
    if (type !== 'hand') return 'invalid_event';
    const bids = (payload.bids ?? {}) as Record<string, unknown>;
    const tricks = (payload.tricks ?? {}) as Record<string, unknown>;
    let total = 0;
    for (const p of ids) {
      if (!intIn(bids[p], 0, 13)) return 'invalid_bid';
      if (!intIn(tricks[p], 0, 13)) return 'invalid_tricks';
      total += tricks[p] as number;
    }
    return total === 13 ? null : 'tricks_must_total_13';
  },
};
