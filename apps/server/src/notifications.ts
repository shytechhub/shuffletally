import { Router } from 'express';
import { and, desc, eq, inArray, isNull, lt, ne, sql } from 'drizzle-orm';
import { db } from './db/client';
import {
  groupMembers,
  groups,
  notifications,
  players,
  sessionPlayers,
  sessions,
  settlements,
  users,
} from './db/schema';
import { requireUser } from './auth/session';

/**
 * In-app notifications (doc 08). Only what the plan agreed:
 * game started (group members), game finished with your result (players), name claimed /
 * new member (admins), and one reminder to the group creator when a game still has unsettled
 * lines after 3 days. Wording lives in the web app's locale files; we store type + data.
 */
type NewNote = {
  userId: string;
  groupId?: string;
  gameId?: string;
  type: string;
  data?: Record<string, unknown>;
};

async function add(notes: NewNote[]) {
  if (notes.length)
    await db.insert(notifications).values(notes.map((n) => ({ ...n, data: n.data ?? {} })));
}

const groupName = async (groupId: string) =>
  (await db.select({ name: groups.name }).from(groups).where(eq(groups.id, groupId)))[0]?.name ??
  '';

export async function onGameStarted(
  groupId: string,
  gameId: string,
  starterId: string,
  gameType: string,
) {
  try {
    const [starter] = await db
      .select({ name: users.displayName })
      .from(users)
      .where(eq(users.id, starterId));
    const members = await db
      .select({ userId: groupMembers.userId })
      .from(groupMembers)
      .where(and(eq(groupMembers.groupId, groupId), ne(groupMembers.userId, starterId)));
    const g = await groupName(groupId);
    await add(
      members.map((m) => ({
        userId: m.userId,
        groupId,
        gameId,
        type: 'game_started',
        data: { gameType, by: starter?.name, group: g },
      })),
    );
  } catch (err) {
    console.error('[notify] game_started', err);
  }
}

export async function onGameFinished(gameId: string, nets: Record<string, number>) {
  try {
    const [s] = await db.select().from(sessions).where(eq(sessions.id, gameId));
    const seated = await db
      .select({ playerId: players.id, userId: players.userId })
      .from(sessionPlayers)
      .innerJoin(players, eq(players.id, sessionPlayers.playerId))
      .where(eq(sessionPlayers.sessionId, gameId));
    const g = await groupName(s.groupId);
    await add(
      seated
        .filter((p) => p.userId)
        .map((p) => ({
          userId: p.userId!,
          groupId: s.groupId,
          gameId,
          type: 'game_finished',
          data: {
            gameType: s.gameType,
            group: g,
            net: nets[p.playerId] ?? 0,
            currency: s.currency,
          },
        })),
    );
  } catch (err) {
    console.error('[notify] game_finished', err);
  }
}

/** Name claimed (from the list or by phone) or a brand-new member — tell the admins. */
export async function onMemberJoined(
  groupId: string,
  userId: string,
  playerName: string,
  method: string,
) {
  try {
    const admins = await db
      .select({ userId: groupMembers.userId })
      .from(groupMembers)
      .where(
        and(
          eq(groupMembers.groupId, groupId),
          eq(groupMembers.role, 'admin'),
          ne(groupMembers.userId, userId),
        ),
      );
    const g = await groupName(groupId);
    const type = method === 'new' ? 'member_joined' : 'name_claimed';
    await add(
      admins.map((a) => ({
        userId: a.userId,
        groupId,
        type,
        data: { name: playerName, group: g, method },
      })),
    );
  } catch (err) {
    console.error('[notify] member', err);
  }
}

/** One reminder per game to the group creator when lines are still unsettled after 3 days. */
async function remindUnsettled(userId: string) {
  const cutoff = new Date(Date.now() - 3 * 86_400_000);
  const due = await db
    .selectDistinct({
      gameId: sessions.id,
      groupId: sessions.groupId,
      gameType: sessions.gameType,
      group: groups.name,
    })
    .from(sessions)
    .innerJoin(groups, eq(groups.id, sessions.groupId))
    .innerJoin(settlements, eq(settlements.sessionId, sessions.id))
    .where(
      and(
        eq(groups.createdBy, userId),
        eq(sessions.status, 'finished'),
        lt(sessions.endedAt, cutoff),
        isNull(settlements.settledAt),
      ),
    );
  if (!due.length) return;
  const already = await db
    .select({ gameId: notifications.gameId })
    .from(notifications)
    .where(
      and(
        eq(notifications.userId, userId),
        eq(notifications.type, 'unsettled_reminder'),
        inArray(
          notifications.gameId,
          due.map((d) => d.gameId),
        ),
      ),
    );
  const done = new Set(already.map((a) => a.gameId));
  await add(
    due
      .filter((d) => !done.has(d.gameId))
      .map((d) => ({
        userId,
        groupId: d.groupId,
        gameId: d.gameId,
        type: 'unsettled_reminder',
        data: { gameType: d.gameType, group: d.group },
      })),
  );
}

export const notificationsRouter = Router();
notificationsRouter.use(requireUser);

notificationsRouter.get('/', async (req, res) => {
  const me = req.user!.id;
  await remindUnsettled(me).catch((err) => console.error('[notify] reminder', err));
  const list = await db
    .select()
    .from(notifications)
    .where(eq(notifications.userId, me))
    .orderBy(desc(notifications.createdAt))
    .limit(50);
  const [{ unread }] = await db
    .select({ unread: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.userId, me), isNull(notifications.readAt)));
  res.json({
    unread,
    notifications: list.map((n) => ({
      id: n.id,
      type: n.type,
      groupId: n.groupId,
      gameId: n.gameId,
      data: n.data,
      read: n.readAt !== null,
      createdAt: n.createdAt.toISOString(),
    })),
  });
});

notificationsRouter.post('/read-all', async (req, res) => {
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, req.user!.id), isNull(notifications.readAt)));
  res.json({ ok: true });
});
