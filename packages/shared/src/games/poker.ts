import { splitEvenly } from '../rummy';
import { activeEvents, intIn, type AnyEvent, type BaseState, type Engine } from './types';

/**
 * Poker — home cash game (doc 01). The app tracks money in and out, not hands:
 * everyone starts with one buy-in; rebuys add more; at the end each player's final
 * chip value is entered. Net = cash-out − bought in. If the chips counted don't match
 * what was bought in (miscount), the difference is shared equally and shown.
 */
export const POKER_STYLES = ['holdem', 'omaha', 'draw', 'stud', 'dealers'] as const;
export type PokerStyle = (typeof POKER_STYLES)[number];

export interface PokerRules {
  game: 'poker';
  variant: 'cash';
  /** Which poker the table plays (label only — scoring is the same). */
  style: PokerStyle;
  /** Default buy-in / rebuy amount, minor units. */
  buyIn: number;
  allowRebuy: boolean;
  /** Most rebuys per player (0 = no limit). Sitting back down after leaving doesn't count. */
  maxRebuys: number;
  /** Local time rebuys close, "HH:MM" (shown on the table; checked on the device). Null = open all night. */
  rebuyUntil: string | null;
  /** Chips handed out per buy-in (0 = chips are counted in money). */
  chipsPerBuyIn: number;
  /** Reminder only, e.g. "10/20". */
  blinds: string;
  /** Chip count doesn't match money in play: share the difference, or recount before ending. */
  miscount: 'split' | 'recount';
  /** Free-text house notes ("No string bets"). */
  notes: string;
}

export const POKER_DEFAULTS: Omit<PokerRules, 'game' | 'variant'> = {
  style: 'holdem',
  buyIn: 2000,
  allowRebuy: true,
  maxRebuys: 0,
  rebuyUntil: null,
  chipsPerBuyIn: 0,
  blinds: '',
  miscount: 'split',
  notes: '',
};

const text = (v: unknown, max: number) =>
  String(v ?? '')
    .replace(/[\u0000-\u001f]+/g, ' ')
    .trim()
    .slice(0, max);

export interface PokerState extends BaseState {
  boughtIn: Record<string, number>;
  buyIns: Record<string, number>;
  rebuys: Record<string, number>;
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
  defaults: () => ({ game: 'poker', variant: 'cash', ...POKER_DEFAULTS }),
  sanitize(input, variant) {
    if (variant !== 'cash') return null;
    const r = (input ?? {}) as Partial<PokerRules>;
    const buyIn = r.buyIn === undefined ? 2000 : Number(r.buyIn);
    if (!intIn(buyIn, 1, 100_000_000)) return null;
    const maxRebuys = r.maxRebuys === undefined ? 0 : Number(r.maxRebuys);
    if (!intIn(maxRebuys, 0, 50)) return null;
    const chipsPerBuyIn = r.chipsPerBuyIn === undefined ? 0 : Number(r.chipsPerBuyIn);
    if (!intIn(chipsPerBuyIn, 0, 10_000_000)) return null;
    const until = r.rebuyUntil ? String(r.rebuyUntil) : null;
    if (until !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(until)) return null;
    return {
      game: 'poker',
      variant: 'cash',
      style: POKER_STYLES.includes(r.style as PokerStyle) ? (r.style as PokerStyle) : 'holdem',
      buyIn,
      allowRebuy: r.allowRebuy !== false,
      maxRebuys,
      rebuyUntil: until,
      chipsPerBuyIn,
      blinds: text(r.blinds, 20),
      miscount: r.miscount === 'recount' ? 'recount' : 'split',
      notes: text(r.notes, 300),
    };
  },
  compute(rules, ids, events) {
    const { list, ended } = activeEvents(events);
    const boughtIn: Record<string, number> = Object.fromEntries(ids.map((p) => [p, rules.buyIn]));
    const buyIns: Record<string, number> = Object.fromEntries(ids.map((p) => [p, 1]));
    /** Rebuys while still playing (sitting back down after leaving is not a rebuy). */
    const rebuys: Record<string, number> = Object.fromEntries(ids.map((p) => [p, 0]));
    const cashOut: Record<string, number | null> = Object.fromEntries(ids.map((p) => [p, null]));
    /** Chips taken off the table before sitting back down (kept when they buy back in). */
    const banked: Record<string, number> = Object.fromEntries(ids.map((p) => [p, 0]));
    for (const e of list) {
      const pid = String(e.payload.playerId);
      if (!ids.includes(pid)) continue;
      if (e.type === 'buyin') {
        boughtIn[pid] += Number(e.payload.amount);
        buyIns[pid] += 1;
        if (cashOut[pid] !== null)
          banked[pid] += cashOut[pid] as number; // back in: keep what they took
        else rebuys[pid] += 1;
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
      rebuys,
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
      if (state.cashOut[pid] === null) {
        if (!rules.allowRebuy) return 'rebuy_not_allowed';
        if (rules.maxRebuys && state.rebuys[pid] >= rules.maxRebuys) return 'rebuy_limit';
      }
      if (!intIn(payload.amount, 1, 100_000_000)) return 'invalid_amount';
      return null;
    }
    if (type === 'cashout')
      return intIn(payload.amount, 0, 1_000_000_000) ? null : 'invalid_amount';
    return 'invalid_event';
  },
  canEnd: (rules, _ids, state) =>
    !state.allCashedOut
      ? 'cashout_missing'
      : rules.miscount === 'recount' && state.bankDiff
        ? 'count_off'
        : null,
};

export type { AnyEvent };
