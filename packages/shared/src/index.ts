export const GAME_TYPES = ['rummy13', 'rummy7', 'poker', 'blackjack', 'spades'] as const;
export type GameType = (typeof GAME_TYPES)[number];

export const GAME_SUITS: Record<GameType, string> = {
  rummy13: '♠',
  rummy7: '♥',
  poker: '♣',
  blackjack: '♦',
  spades: '♠',
};

export interface HealthResponse {
  ok: boolean;
  db: boolean;
  time: string;
}
