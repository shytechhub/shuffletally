import { activeEvents, intIn, type AnyEvent, type BaseState, type Engine } from './types';
import { teamsOf, type Team } from './spades';

/**
 * Contract bridge, Chicago scoring: deals are scored one at a time (duplicate-style scores)
 * with vulnerability set by the deal number in each round of four:
 *   deal 1 nobody · deal 2 and 3 the dealer's side · deal 4 both.
 * Seats 1 & 3 are North–South (team A), seats 2 & 4 East–West (team B). Dealer rotates.
 * Money = point difference × point value, shared across each team (like Spades).
 */
export type Strain = 'C' | 'D' | 'H' | 'S' | 'NT';
export const STRAINS: Strain[] = ['C', 'D', 'H', 'S', 'NT'];

export interface BridgeRules {
  game: 'bridge';
  variant: 'chicago';
  /** Money per point, minor units (default 1 = 1¢ per point). */
  pointValue: number;
}

export interface BridgeContract {
  level: number; // 1–7
  strain: Strain;
  doubled: 0 | 1 | 2; // none, doubled, redoubled
}

export interface BridgeHand {
  eventId: string;
  number: number;
  dealer: string;
  vulnerable: Record<Team, boolean>;
  passed: boolean;
  declarer: string | null;
  declarerTeam: Team | null;
  contract: BridgeContract | null;
  tricks: number | null;
  /** +n made with n overtricks, 0 exactly, −n down n. */
  result: number | null;
  score: Record<Team, number>;
}

export interface BridgeState extends BaseState {
  teams: Record<Team, string[]>;
  score: Record<Team, number>;
  hands: BridgeHand[];
  /** Next deal: number, dealer, vulnerability. */
  next: { number: number; dealer: string; vulnerable: Record<Team, boolean> };
  winningTeam: Team | null;
}

const teamOfSeat = (seat: number): Team => (seat % 2 === 0 ? 'A' : 'B');

/** Chicago vulnerability for deal n (1-based) with seat order ids. */
export function chicagoDeal(n: number, ids: string[]) {
  const pos = (n - 1) % 4;
  const dealerSeat = (n - 1) % 4;
  const dealerTeam = teamOfSeat(dealerSeat);
  const vulnerable: Record<Team, boolean> =
    pos === 0
      ? { A: false, B: false }
      : pos === 3
        ? { A: true, B: true }
        : { A: dealerTeam === 'A', B: dealerTeam === 'B' };
  return { number: n, dealer: ids[dealerSeat], vulnerable };
}

/** Score for the declaring side (positive) or defenders (negative), duplicate-style. */
export function bridgeScore(c: BridgeContract, tricks: number, vul: boolean): number {
  const need = c.level + 6;
  const mult = c.doubled === 2 ? 4 : c.doubled === 1 ? 2 : 1;
  if (tricks >= need) {
    const per = c.strain === 'C' || c.strain === 'D' ? 20 : 30;
    const contractPts = (c.strain === 'NT' ? 40 + 30 * (c.level - 1) : per * c.level) * mult;
    let s = contractPts;
    s += contractPts >= 100 ? (vul ? 500 : 300) : 50;
    if (c.level === 6) s += vul ? 750 : 500;
    if (c.level === 7) s += vul ? 1500 : 1000;
    if (c.doubled) s += c.doubled === 2 ? 100 : 50;
    const over = tricks - need;
    if (over > 0) {
      if (!c.doubled) s += over * (c.strain === 'C' || c.strain === 'D' ? 20 : 30);
      else s += over * (vul ? 200 : 100) * (c.doubled === 2 ? 2 : 1);
    }
    return s;
  }
  const down = need - tricks;
  if (!c.doubled) return -down * (vul ? 100 : 50);
  let pen = 0;
  for (let i = 1; i <= down; i++) {
    if (vul) pen += i === 1 ? 200 : 300;
    else pen += i === 1 ? 100 : i <= 3 ? 200 : 300;
  }
  return -pen * (c.doubled === 2 ? 2 : 1);
}

export const bridge: Engine<BridgeRules, BridgeState> = {
  game: 'bridge',
  variants: ['chicago'],
  players: { min: 4, max: 4 },
  scoreEvents: ['hand'],
  defaults: () => ({ game: 'bridge', variant: 'chicago', pointValue: 1 }),
  sanitize(input, variant, playerIds) {
    if (variant !== 'chicago' || playerIds.length !== 4) return null;
    const r = (input ?? {}) as Partial<BridgeRules>;
    const pointValue = r.pointValue === undefined ? 1 : Number(r.pointValue);
    if (!intIn(pointValue, 0, 1_000_000)) return null;
    return { game: 'bridge', variant: 'chicago', pointValue };
  },
  compute(rules, ids, events: AnyEvent[]) {
    const { list, ended } = activeEvents(events);
    const teams = teamsOf(ids);
    const score: Record<Team, number> = { A: 0, B: 0 };
    const hands: BridgeHand[] = [];
    for (const e of list) {
      if (e.type !== 'hand') continue;
      const deal = chicagoDeal(hands.length + 1, ids);
      const p = e.payload;
      if (p.passed) {
        hands.push({
          eventId: e.id,
          ...deal,
          passed: true,
          declarer: null,
          declarerTeam: null,
          contract: null,
          tricks: null,
          result: null,
          score: { A: 0, B: 0 },
        });
        continue;
      }
      const declarer = String(p.declarer);
      const dTeam: Team = teams.A.includes(declarer) ? 'A' : 'B';
      const contract: BridgeContract = {
        level: Number(p.level),
        strain: p.strain as Strain,
        doubled: Number(p.doubled ?? 0) as 0 | 1 | 2,
      };
      const tricks = Number(p.tricks);
      const pts = bridgeScore(contract, tricks, deal.vulnerable[dTeam]);
      const handScore: Record<Team, number> = { A: 0, B: 0 };
      if (pts >= 0) handScore[dTeam] = pts;
      else handScore[dTeam === 'A' ? 'B' : 'A'] = -pts;
      score.A += handScore.A;
      score.B += handScore.B;
      hands.push({
        eventId: e.id,
        ...deal,
        passed: false,
        declarer,
        declarerTeam: dTeam,
        contract,
        tricks,
        result: tricks - (contract.level + 6),
        score: handScore,
      });
    }
    const diff = score.A - score.B;
    const nets = Object.fromEntries(ids.map((p) => [p, 0]));
    // Each team's players share the difference equally (rounding keeps the total at 0).
    const money = Math.abs(diff) * rules.pointValue;
    if (money) {
      const [win, lose] = diff > 0 ? [teams.A, teams.B] : [teams.B, teams.A];
      const half = Math.floor(money / 2);
      nets[win[0]] += money - half;
      nets[win[1]] += half;
      nets[lose[0]] -= money - half;
      nets[lose[1]] -= half;
    }
    const winningTeam: Team | null = ended && diff !== 0 ? (diff > 0 ? 'A' : 'B') : null;
    return {
      finished: ended,
      winnerId: null,
      nets,
      teams,
      score,
      hands,
      next: chicagoDeal(hands.length + 1, ids),
      winningTeam,
    };
  },
  validate(_rules, ids, state, type, payload) {
    if (state.finished) return 'game_finished';
    if (type !== 'hand') return 'invalid_event';
    if (payload.passed === true) return null;
    if (!ids.includes(String(payload.declarer))) return 'invalid_player';
    if (!intIn(payload.level, 1, 7)) return 'invalid_contract';
    if (!STRAINS.includes(payload.strain as Strain)) return 'invalid_contract';
    if (!intIn(payload.doubled ?? 0, 0, 2)) return 'invalid_contract';
    if (!intIn(payload.tricks, 0, 13)) return 'invalid_tricks';
    return null;
  },
};
