import type { GameType } from '../index';
import { blackjack } from './blackjack';
import { poker } from './poker';
import { rummy13, rummy7 } from './rummyEngine';
import { spades } from './spades';
import { rummy21 } from './rummy21';
import { bridge } from './bridge';
import type { BaseState, Engine } from './types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const ENGINES: Record<GameType, Engine<any, BaseState & any>> = {
  rummy13,
  rummy7,
  rummy21,
  poker,
  blackjack,
  spades,
  bridge,
};

export * from './types';
export * from './poker';
export * from './blackjack';
export * from './spades';
export * from './rummy21';
export * from './bridge';
