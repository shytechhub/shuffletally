import { activeEvents, intIn, type BaseState, type Engine } from './types';

/**
 * Blackjack with one player as the bank (doc 01). Each hand, every other player has a bet
 * and an outcome; the bank takes the opposite of everyone's result, so totals stay zero-sum.
 */
export type BjOutcome =
  'win' | 'lose' | 'push' | 'blackjack' | 'doubleWin' | 'doubleLose' | 'surrender' | 'out';

export interface BlackjackRules {
  game: 'blackjack';
  variant: 'bank';
  bankPlayerId: string;
  /** Default bet per hand, minor units. */
  bet: number;
  blackjackPays: '3:2' | '6:5';
  allowSurrender: boolean;
}

export interface BlackjackState extends BaseState {
  hands: {
    eventId: string;
    number: number;
    results: Record<string, { bet: number; outcome: BjOutcome; amount: number }>;
  }[];
}

export const BJ_OUTCOMES: BjOutcome[] = [
  'win',
  'lose',
  'push',
  'blackjack',
  'doubleWin',
  'doubleLose',
  'surrender',
  'out',
];

export function bjAmount(rules: BlackjackRules, bet: number, outcome: BjOutcome): number {
  switch (outcome) {
    case 'win':
      return bet;
    case 'lose':
      return -bet;
    case 'blackjack':
      return rules.blackjackPays === '3:2' ? Math.round((bet * 3) / 2) : Math.round((bet * 6) / 5);
    case 'doubleWin':
      return 2 * bet;
    case 'doubleLose':
      return -2 * bet;
    case 'surrender':
      return -Math.round(bet / 2);
    default:
      return 0; // push, out
  }
}

export const blackjack: Engine<BlackjackRules, BlackjackState> = {
  game: 'blackjack',
  variants: ['bank'],
  players: { min: 2, max: 8 },
  scoreEvents: ['hand'],
  defaults: () => ({
    game: 'blackjack',
    variant: 'bank',
    bankPlayerId: '',
    bet: 500,
    blackjackPays: '3:2',
    allowSurrender: true,
  }),
  sanitize(input, variant, ids) {
    if (variant !== 'bank') return null;
    const r = (input ?? {}) as Partial<BlackjackRules>;
    const bet = r.bet === undefined ? 500 : Number(r.bet);
    const bank = String(r.bankPlayerId ?? ids[0] ?? '');
    if (!intIn(bet, 1, 100_000_000) || !ids.includes(bank)) return null;
    return {
      game: 'blackjack',
      variant: 'bank',
      bankPlayerId: bank,
      bet,
      blackjackPays: r.blackjackPays === '6:5' ? '6:5' : '3:2',
      allowSurrender: r.allowSurrender !== false,
    };
  },
  compute(rules, ids, events) {
    const { list, ended } = activeEvents(events);
    const nets: Record<string, number> = Object.fromEntries(ids.map((p) => [p, 0]));
    const hands: BlackjackState['hands'] = [];
    for (const e of list) {
      if (e.type !== 'hand') continue;
      const results: BlackjackState['hands'][number]['results'] = {};
      for (const pid of ids) {
        if (pid === rules.bankPlayerId) continue;
        const r = e.payload.results?.[pid];
        if (!r) continue;
        const amount = bjAmount(rules, Number(r.bet), r.outcome as BjOutcome);
        results[pid] = { bet: Number(r.bet), outcome: r.outcome, amount };
        nets[pid] += amount;
        nets[rules.bankPlayerId] -= amount;
      }
      hands.push({ eventId: e.id, number: hands.length + 1, results });
    }
    const best = Math.max(...ids.map((p) => nets[p]));
    const top = ids.filter((p) => nets[p] === best);
    return {
      finished: ended,
      winnerId: ended && best > 0 && top.length === 1 ? top[0] : null,
      nets,
      hands,
    };
  },
  validate(rules, ids, state, type, payload) {
    if (state.finished) return 'game_finished';
    if (type !== 'hand') return 'invalid_event';
    const results = (payload.results ?? {}) as Record<string, { bet?: unknown; outcome?: unknown }>;
    const seated = ids.filter((p) => p !== rules.bankPlayerId);
    let anyIn = false;
    for (const pid of Object.keys(results)) if (!seated.includes(pid)) return 'invalid_player';
    for (const pid of seated) {
      const r = results[pid];
      if (!r) return 'missing_result';
      if (!BJ_OUTCOMES.includes(r.outcome as BjOutcome)) return 'invalid_outcome';
      if (r.outcome === 'surrender' && !rules.allowSurrender) return 'invalid_outcome';
      if (r.outcome !== 'out') {
        anyIn = true;
        if (!intIn(r.bet, 1, 100_000_000)) return 'invalid_amount';
      }
    }
    return anyIn ? null : 'missing_result';
  },
};
