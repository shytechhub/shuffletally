import {
  pgTable,
  uuid,
  text,
  char,
  integer,
  jsonb,
  timestamp,
  primaryKey,
  unique,
} from 'drizzle-orm/pg-core';

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
};

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  phoneHash: text('phone_hash').unique(),
  displayName: text('display_name').notNull(),
  locale: text('locale').notNull().default('en'),
  ...timestamps,
});

export const groups = pgTable('groups', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  inviteCode: text('invite_code').notNull().unique(),
  currency: char('currency', { length: 3 }).notNull().default('USD'),
  createdBy: uuid('created_by').references(() => users.id),
  freeGamesLeft: integer('free_games_left').notNull().default(5),
  plan: text('plan').notNull().default('free'),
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

export const sessions = pgTable('sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  groupId: uuid('group_id')
    .notNull()
    .references(() => groups.id, { onDelete: 'cascade' }),
  gameType: text('game_type').notNull(),
  tableLabel: text('table_label').notNull().default('Table 1'),
  currency: char('currency', { length: 3 }).notNull(),
  rulesSnapshot: jsonb('rules_snapshot').notNull().default({}),
  status: text('status').notNull().default('live'),
  startedBy: uuid('started_by').references(() => users.id),
  scorekeeperUserId: uuid('scorekeeper_user_id').references(() => users.id),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  ...timestamps,
});

/** Append-only score log. Never update or delete rows; corrections are new events. */
export const events = pgTable('events', {
  id: uuid('id').primaryKey().defaultRandom(),
  sessionId: uuid('session_id')
    .notNull()
    .references(() => sessions.id, { onDelete: 'cascade' }),
  deviceId: text('device_id').notNull(),
  userId: uuid('user_id').references(() => users.id),
  type: text('type').notNull(),
  payload: jsonb('payload').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Lower-case, trimmed, single-spaced — used for per-group unique names. */
export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}
