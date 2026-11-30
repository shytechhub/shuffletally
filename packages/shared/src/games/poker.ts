import { splitEvenly } from '../rummy';
import { activeEvents, intIn, type AnyEvent, type BaseState, type Engine } from './types';

/**
 * Poker — home cash game (doc 01). The app tracks money in and out, not hands:
 * everyone starts with one buy-in; rebuys add more; at the end each player's final
 * chip value is entered. Net = cash-out − bought in. If the chips counted don't match
 * what was bought in (miscount), the difference is shared equally and shown.
 */
export interface PokerRules {
  game: 'poker';
  variant: 'cash';
  /** Default buy-in / rebuy amount, minor units. */
  buyIn: number;
  allowRebuy: boolean;
}

export interface PokerState extends BaseState {
  boughtIn: Record<string, number>;
  buyIns: Record<string, number>;
  cashOut: Record<string, number | null>;
  /** Part of cashOut taken before sitting back down. */
  banked: Record<string, number>;
  /** Σ cash-out − Σ bought in, once everyone has cashed out (0 = bank balances). */
  bankDiff: number | null;
  allCashedOut: boolean;
  events: number;
}

export const poker: Engine<PokerRules, PokerState> = {
  game: 'poker',
  variants: ['cash'],
  players: { min: 2, max: 10 },
  scoreEvents: ['buyin', 'cashout'],
  defaults: () => ({ game: 'poker', variant: 'cash', buyIn: 2000, allowRebuy: true }),
  sanitize(input, variant) {
    if (variant !== 'cash') return null;
    const r = (input ?? {}) as Partial<PokerRules>;
    const buyIn = r.buyIn === undefined ? 2000 : Number(r.buyIn);
    if (!intIn(buyIn, 1, 100_000_000)) return null;
    return { game: 'poker', variant: 'cash', buyIn, allowRebuy: r.allowRebuy !== false };
  },
  compute(rules, ids, events) {
    const { list, ended } = activeEvents(events);
    const boughtIn: Record<string, number> = Object.fromEntries(ids.map((p) => [p, rules.buyIn]));
    const buyIns: Record<string, number> = Object.fromEntries(ids.map((p) => [p, 1]));
    const cashOut: Record<string, number | null> = Object.fromEntries(ids.map((p) => [p, null]));
    /** Chips taken off the table before sitting back down (kept when they buy back in). */
    const banked: Record<string, number> = Object.fromEntries(ids.map((p) => [p, 0]));
    for (const e of list) {
      const pid = String(e.payload.playerId);
      if (!ids.includes(pid)) continue;
      if (e.type === 'buyin') {
        boughtIn[pid] += Number(e.payload.amount);
        buyIns[pid] += 1;
        if (cashOut[pid] !== null) banked[pid] += cashOut[pid] as number; // back in: keep what they took
        cashOut[pid] = null;
      } else if (e.type === 'cashout') {
        cashOut[pid] = Number(e.payload.amount);
      }
    }
    // Total taken off the table = earlier cash-outs + the latest one.
    for (const p of ids) if (cashOut[p] !== null) cashOut[p] = (cashOut[p] as number) + banked[p];
    const allCashedOut = ids.every((p) => cashOut[p] !== null);
    const totalIn = ids.reduce((a, p) => a + boughtIn[p], 0);
    const totalOut = ids.reduce((a, p) => a + (cashOut[p] ?? 0), 0);
    const bankDiff = allCashedOut ? totalOut - totalIn : null;
    const nets: Record<string, number> = Object.fromEntries(
      ids.map((p) => [p, cashOut[p] === null ? 0 : (cashOut[p] as number) - boughtIn[p]]),
    );
    if (allCashedOut && bankDiff) {
      const fix = splitEvenly(Math.abs(bankDiff), ids);
      for (const p of ids) nets[p] -= Math.sign(bankDiff) * fix[p];
    }
    const best = allCashedOut ? Math.max(...ids.map((p) => nets[p])) : 0;
    const top = ids.filter((p) => nets[p] === best);
    return {
      finished: ended,
      winnerId: ended && allCashedOut && best > 0 && top.length === 1 ? top[0] : null,
      nets: allCashedOut ? nets : Object.fromEntries(ids.map((p) => [p, 0])),
      boughtIn,
      buyIns,
      cashOut,
      banked,
      bankDiff,
      allCashedOut,
      events: list.length,
    };
  },
  validate(rules, ids, state, type, payload) {
    if (state.finished) return 'game_finished';
    const pid = String(payload.playerId ?? '');
    if (!ids.includes(pid)) return 'invalid_player';
    if (type === 'buyin') {
      // Rebuys off still lets someone who cashed out sit back down.
      if (!rules.allowRebuy && state.cashOut[pid] === null) return 'rebuy_not_allowed';
      if (!intIn(payload.amount, 1, 100_000_000)) return 'invalid_amount';
      return null;
    }
    if (type === 'cashout')
      return intIn(payload.amount, 0, 1_000_000_000) ? null : 'invalid_amount';
    return 'invalid_event';
  },
  canEnd: (_r, _ids, state) => (state.allCashedOut ? null : 'cashout_missing'),
};

export type { AnyEvent };
