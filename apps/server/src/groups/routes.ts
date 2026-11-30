import { Router } from 'express';
import { and, count, eq, sql } from 'drizzle-orm';
import {
  GROUP_NAME_MAX,
  isCurrency,
  type GroupDetail,
  type GroupSummary,
} from '@shuffletally/shared';
import { db } from '../db/client';
import { groupMembers, groups, normalizeName, players } from '../db/schema';
import { config } from '../config';
import { requireUser } from '../auth/session';
import { makeInviteCode } from './invite';

export const groupsRouter = Router();
groupsRouter.use(requireUser);

// Written with explicit table names: Drizzle drops qualifiers on single-table selects.
export const playerCount = sql<number>`(select count(*)::int from players p where p.group_id = "groups"."id")`;

function cleanName(input: unknown): string | null {
  const name = String(input ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  return name.length >= 1 && name.length <= GROUP_NAME_MAX ? name : null;
}

/** My groups. */
groupsRouter.get('/', async (req, res) => {
  const rows = await db
    .select({
      id: groups.id,
      name: groups.name,
      currency: groups.currency,
      inviteCode: groups.inviteCode,
      plan: groups.plan,
      freeGamesLeft: groups.freeGamesLeft,
      tableColor: groups.tableColor,
      accent: groups.accent,
      role: groupMembers.role,
      playerCount,
    })
    .from(groupMembers)
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .where(eq(groupMembers.userId, req.user!.id))
    .orderBy(groups.createdAt);
  res.json({ groups: rows as GroupSummary[] });
});

/** Create a group. The creator becomes admin and the first (claimed) player. */
groupsRouter.post('/', async (req, res) => {
  const user = req.user!;
  if (!user.displayName) return res.status(400).json({ error: 'name_required' });
  const name = cleanName(req.body?.name);
  if (!name) return res.status(400).json({ error: 'invalid_group_name' });
  const currency = req.body?.currency;
  if (!isCurrency(currency)) return res.status(400).json({ error: 'invalid_currency' });

  // Doc 06: free groups per verified phone, ever (deleting doesn't reset). Paid plans come later.
  const [{ created }] = await db
    .select({ created: count() })
    .from(groups)
    .where(eq(groups.createdBy, user.id));
  if (created >= config.freeGroupsPerUser) {
    return res.status(403).json({ error: 'free_group_limit' });
  }

  const group = await db.transaction(async (tx) => {
    let inserted: typeof groups.$inferSelect | undefined;
    for (let attempt = 0; attempt < 5 && !inserted; attempt++) {
      [inserted] = await tx
        .insert(groups)
        .values({
          name,
          currency,
          inviteCode: makeInviteCode(name),
          createdBy: user.id,
          freeGamesLeft: config.freeGamesPerGroup,
        })
        .onConflictDoNothing({ target: groups.inviteCode })
        .returning();
    }
    if (!inserted) throw new Error('could not allocate invite code');
    await tx.insert(groupMembers).values({ groupId: inserted.id, userId: user.id, role: 'admin' });
    await tx.insert(players).values({
      groupId: inserted.id,
      displayName: user.displayName!,
      normalizedName: normalizeName(user.displayName!),
      phoneHash: user.phoneHash,
      userId: user.id,
      claimedAt: new Date(),
    });
    return inserted;
  });

  res.status(201).json({ group: { id: group.id, inviteCode: group.inviteCode } });
});

/** One group with its players — members only. */
groupsRouter.get('/:id', async (req, res) => {
  const id = String(req.params.id);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return res.status(404).json({ error: 'not_found' });
  const [row] = await db
    .select({
      id: groups.id,
      name: groups.name,
      currency: groups.currency,
      inviteCode: groups.inviteCode,
      plan: groups.plan,
      freeGamesLeft: groups.freeGamesLeft,
      tableColor: groups.tableColor,
      accent: groups.accent,
      houseRules: groups.houseRules,
      gameThemes: groups.gameThemes,
      role: groupMembers.role,
      playerCount,
    })
    .from(groupMembers)
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .where(and(eq(groupMembers.groupId, id), eq(groupMembers.userId, req.user!.id)))
    .limit(1);
  if (!row) return res.status(404).json({ error: 'not_found' });

  const list = await db
    .select({
      id: players.id,
      displayName: players.displayName,
      userId: players.userId,
      phoneHash: players.phoneHash,
      role: groupMembers.role,
    })
    .from(players)
    .leftJoin(
      groupMembers,
      and(eq(groupMembers.groupId, players.groupId), eq(groupMembers.userId, players.userId)),
    )
    .where(eq(players.groupId, id))
    .orderBy(players.createdAt);
  const admin = row.role === 'admin';

  const detail: GroupDetail = {
    ...(row as GroupSummary),
    houseRules: (row.houseRules ?? {}) as GroupDetail['houseRules'],
    gameThemes: (row.gameThemes ?? {}) as GroupDetail['gameThemes'],
    players: list.map((p) => ({
      id: p.id,
      displayName: p.displayName,
      claimed: p.userId !== null,
      isMe: p.userId === req.user!.id,
      ...(admin ? { hasPhone: p.phoneHash !== null, isAdmin: p.role === 'admin' } : {}),
    })),
  };
  res.json({ group: detail });
});
