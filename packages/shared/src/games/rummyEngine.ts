import {
  PLAYER_LIMITS,
  RUMMY_VARIANTS,
  computeRummy,
  defaultRules,
  sanitizeRules,
  validateRound,
  type GameEvent,
  type RummyGame,
  type RummyRules,
  type RummyState,
  type RummyVariant,
} from '../rummy';
import type { Engine } from './types';

const make = (game: RummyGame): Engine<RummyRules, RummyState> => ({
  game,
  variants: RUMMY_VARIANTS[game],
  players: PLAYER_LIMITS[game],
  scoreEvents: ['round', 'rejoin'],
  defaults: (v) => defaultRules(game, v as RummyVariant),
  sanitize: (input, v) => sanitizeRules(input, game, v as RummyVariant),
  compute: (rules, ids, events) => computeRummy(rules, ids, events as GameEvent[]),
  validate(rules, ids, state, type, payload) {
    if (type === 'round') return validateRound(rules, ids, state, payload as never);
    if (type === 'rejoin') {
      if (state.finished) return 'game_finished';
      return state.rejoinScore !== null && state.out.includes(String(payload.playerId))
        ? null
        : 'rejoin_not_allowed';
    }
    return 'invalid_event';
  },
});

export const rummy13 = make('rummy13');
export const rummy7 = make('rummy7');
