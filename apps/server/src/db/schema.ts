import {
  pgTable,
  uuid,
  text,
  char,
  integer,
  jsonb,
  timestamp,
  primaryKey,
  index,
  bigserial,
  bigint,
  uniqueIndex,
  unique,
} from 'drizzle-orm/pg-core';

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
};

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  phoneHash: text('phone_hash').unique(),
  /** Null until the user picks a name right after first sign-in. */
  displayName: text('display_name'),
  locale: text('locale').notNull().default('en'),
  /** When the user confirmed they are 18 or older (required to sign in). */
  ageConfirmedAt: timestamp('age_confirmed_at', { withTimezone: true }),
  ...timestamps,
});

/** One-time sign-in codes. Only hashes are stored. */
export const otpCodes = pgTable(
  'otp_codes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    phoneHash: text('phone_hash').notNull(),
    codeHash: text('code_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('otp_codes_phone_created_idx').on(t.phoneHash, t.createdAt)],
);

/** Signed-in devices. The cookie holds a random token; only its hash is stored. */
export const authSessions = pgTable('auth_sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const groups = pgTable('groups', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  inviteCode: text('invite_code').notNull().unique(),
  currency: char('currency', { length: 3 }).notNull().default('USD'),
  createdBy: uuid('created_by').references(() => users.id),
  freeGamesLeft: integer('free_games_left').notNull().default(5),
  plan: text('plan').notNull().default('free'),
  /** House rules saved per game type, used to pre-fill the next game's setup. */
  houseRules: jsonb('house_rules').notNull().default({}),
  /** Last colours saved per game type ({ poker: { tableColor, accent } }). */
  gameThemes: jsonb('game_themes').notNull().default({}),
  tableColor: text('table_color').notNull().default('felt'),
  accent: text('accent').notNull().default('gold'),
  ...timestamps,
});

export const groupMembers = pgTable(
  'group_members',
  {
    groupId: uuid('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ['admin', 'member'] })
      .notNull()
      .default('member'),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.userId] })],
);

export const players = pgTable(
  'players',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    groupId: uuid('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    displayName: text('display_name').notNull(),
    normalizedName: text('normalized_name').notNull(),
    phoneHash: text('phone_hash'),
    userId: uuid('user_id').references(() => users.id),
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [unique('players_group_name_uq').on(t.groupId, t.normalizedName)],
);

/** Who claimed which player name, how, and whether an admin undid it (doc 02). */
export const claimEvents = pgTable('claim_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  groupId: uuid('group_id')
    .notNull()
    .references(() => groups.id, { onDelete: 'cascade' }),
  playerId: uuid('player_id')
    .notNull()
    .references(() => players.id, { onDelete: 'cascade' }),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  /** phone_auto = matched the number the admin entered; manual = picked from the list; new = added themselves */
  method: text('method', { enum: ['phone_auto', 'manual', 'new'] }).notNull(),
  undoneBy: uuid('undone_by').references(() => users.id),
  undoneAt: timestamp('undone_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable('sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  groupId: uuid('group_id')
    .notNull()
    .references(() => groups.id, { onDelete: 'cascade' }),
  gameType: text('game_type').notNull(),
  /** points | pool | deals (rummy). Also kept in rules_snapshot; a column so history can filter. */
  variant: text('variant'),
  tableLabel: text('table_label').notNull().default('Table 1'),
  currency: char('currency', { length: 3 }).notNull(),
  rulesSnapshot: jsonb('rules_snapshot').notNull().default({}),
  /** Colours for this game (null = use the group's). */
  theme: jsonb('theme'),
  status: text('status').notNull().default('live'),
  startedBy: uuid('started_by').references(() => users.id),
  scorekeeperUserId: uuid('scorekeeper_user_id').references(() => users.id),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  ...timestamps,
});

/** Players taking part in a game, in seat order. */
export const sessionPlayers = pgTable(
  'session_players',
  {
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    playerId: uuid('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    seat: integer('seat').notNull(),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.playerId] })],
);

/** Append-only score log. Never update or delete rows; corrections are new events. */
export const events = pgTable(
  'events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Insertion order — the only order events are replayed in. */
    seq: bigserial('seq', { mode: 'number' }).notNull(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    deviceId: text('device_id').notNull(),
    /** Set by the device that created the event, so re-sending it after being offline is harmless. */
    clientId: text('client_id'),
    userId: uuid('user_id').references(() => users.id),
    type: text('type').notNull(),
    payload: jsonb('payload').notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('events_session_client_uq').on(t.sessionId, t.clientId),
    index('events_session_seq_idx').on(t.sessionId, t.seq),
  ],
);

/** Settle-up lines written when a game finishes (amounts in minor units of the game currency). */
export const settlements = pgTable(
  'settlements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    fromPlayerId: uuid('from_player_id')
      .notNull()
      .references(() => players.id),
    toPlayerId: uuid('to_player_id')
      .notNull()
      .references(() => players.id),
    amount: bigint('amount', { mode: 'number' }).notNull(),
    currency: char('currency', { length: 3 }).notNull(),
    settledAt: timestamp('settled_at', { withTimezone: true }),
    settledBy: uuid('settled_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('settlements_session_idx').on(t.sessionId)],
);

/** In-app inbox (doc 08). Push notifications to phones come later. */
export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    groupId: uuid('group_id').references(() => groups.id, { onDelete: 'cascade' }),
    gameId: uuid('game_id').references(() => sessions.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    data: jsonb('data').notNull().default({}),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('notifications_user_created_idx').on(t.userId, t.createdAt)],
);

/** Lower-case, trimmed, single-spaced — used for per-group unique names. */
export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}
