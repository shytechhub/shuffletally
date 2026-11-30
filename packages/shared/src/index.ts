export const GAME_TYPES = [
  'rummy13',
  'rummy7',
  'rummy21',
  'poker',
  'blackjack',
  'spades',
  'bridge',
] as const;
export type GameType = (typeof GAME_TYPES)[number];

export const GAME_SUITS: Record<GameType, string> = {
  rummy13: '♠',
  rummy7: '♥',
  rummy21: '♦',
  poker: '♣',
  blackjack: '♦',
  spades: '♠',
  bridge: '♥',
};

export interface HealthResponse {
  ok: boolean;
  db: boolean;
  time: string;
}

/** Currencies offered for a group. 'PTS' = points only, no currency symbol. */
export const CURRENCIES = ['USD', 'INR', 'GBP', 'EUR', 'CAD', 'AUD', 'AED', 'SGD', 'PTS'] as const;
export type Currency = (typeof CURRENCIES)[number];

export const isCurrency = (v: unknown): v is Currency =>
  typeof v === 'string' && (CURRENCIES as readonly string[]).includes(v);

/** Best-guess currency for where the device is right now (from its time zone). */
export function currencyForTimeZone(tz: string | undefined): Currency {
  const z = tz ?? '';
  if (z === 'Asia/Kolkata' || z === 'Asia/Calcutta') return 'INR';
  if (z === 'Europe/London') return 'GBP';
  if (z.startsWith('Australia/')) return 'AUD';
  if (z === 'Asia/Dubai') return 'AED';
  if (z === 'Asia/Singapore') return 'SGD';
  if (/^America\/(Toronto|Vancouver|Edmonton|Winnipeg|Halifax|St_Johns|Regina)/.test(z))
    return 'CAD';
  if (
    /^Europe\/(Berlin|Paris|Madrid|Rome|Amsterdam|Brussels|Vienna|Dublin|Lisbon|Athens|Helsinki)/.test(
      z,
    )
  )
    return 'EUR';
  return 'USD';
}

/** Group colours (doc 09): the table (page background) and the accent. Admin picks. */
export const TABLE_COLORS = ['felt', 'midnight', 'burgundy', 'charcoal'] as const;
export type TableColor = (typeof TABLE_COLORS)[number];
export const ACCENT_COLORS = ['gold', 'ruby', 'sapphire', 'emerald', 'amethyst', 'silver'] as const;
export type AccentColor = (typeof ACCENT_COLORS)[number];
export interface GroupTheme {
  tableColor: TableColor;
  accent: AccentColor;
}

export const isGroupTheme = (v: unknown): v is GroupTheme =>
  typeof v === 'object' &&
  v !== null &&
  TABLE_COLORS.includes((v as GroupTheme).tableColor) &&
  ACCENT_COLORS.includes((v as GroupTheme).accent);

export interface GroupSummary {
  id: string;
  name: string;
  currency: Currency;
  inviteCode: string;
  role: 'admin' | 'member';
  playerCount: number;
  plan: string;
  freeGamesLeft: number;
  tableColor: TableColor;
  accent: AccentColor;
}

export interface GroupPlayer {
  id: string;
  displayName: string;
  claimed: boolean;
  isMe: boolean;
  /** Admins only: a phone number is saved for auto-claim (the number itself is never sent). */
  hasPhone?: boolean;
  /** Admins only: this player is an admin of the group. */
  isAdmin?: boolean;
}

export interface GroupDetail extends GroupSummary {
  players: GroupPlayer[];
  /** Saved house rules per game type (pre-fill for new games). */
  houseRules: Partial<Record<GameType, Record<string, unknown>>>;
  /** Colours saved per game type; missing = the group's colours. */
  gameThemes: Partial<Record<GameType, GroupTheme>>;
}

export const GROUP_NAME_MAX = 40;

export interface InvitePlayer {
  id: string;
  displayName: string;
  claimed: boolean;
  /** Admin saved a phone number for this name — only that number can claim it. */
  reserved: boolean;
  /** The admin saved *my* phone number for this name — it will be claimed automatically. */
  matchesMe: boolean;
}

export interface InvitePreview {
  id: string;
  name: string;
  currency: Currency;
  inviteCode: string;
  playerCount: number;
  alreadyMember: boolean;
  full: boolean;
  players: InvitePlayer[];
}

export const PLAYER_NAME_MAX = 30;

export * from './rummy';
export * from './settle';

export interface GameSummary {
  id: string;
  gameType: GameType;
  variant: string | null;
  tableLabel: string;
  currency: Currency;
  status: 'live' | 'paused' | 'finished';
  startedAt: string;
  endedAt: string | null;
  playerCount: number;
}

export interface GamePlayer {
  id: string;
  displayName: string;
  seat: number;
}

export interface SettlementLine {
  id: string;
  fromPlayerId: string;
  toPlayerId: string;
  amount: number;
  settled: boolean;
}

export interface GameDetail<R = import('./rummy').RummyRules, E = import('./rummy').GameEvent> {
  game: GameSummary & { groupId: string; groupName: string; rules: R; theme: GroupTheme };
  players: GamePlayer[];
  events: E[];
  settlements: SettlementLine[];
  myPlayerId: string | null;
}
export * from './games/index';
