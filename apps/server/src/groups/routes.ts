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
import { makeInviteCode, normalizeInviteCode } from './invite';

export const groupsRouter = Router();
groupsRouter.use(requireUser);

// Written with explicit table names: Drizzle drops qualifiers on single-table selects.
const playerCount = sql<number>`(select count(*)::int from players p where p.group_id = "groups"."id")`;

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
      role: groupMembers.role,
      playerCount,
    })
    .from(groupMembers)
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .where(and(eq(groupMembers.groupId, id), eq(groupMembers.userId, req.user!.id)))
    .limit(1);
  if (!row) return res.status(404).json({ error: 'not_found' });

  const list = await db
    .select({ id: players.id, displayName: players.displayName, userId: players.userId })
    .from(players)
    .where(eq(players.groupId, id))
    .orderBy(players.createdAt);

  const detail: GroupDetail = {
    ...(row as GroupSummary),
    players: list.map((p) => ({
      id: p.id,
      displayName: p.displayName,
      claimed: p.userId !== null,
      isMe: p.userId === req.user!.id,
    })),
  };
  res.json({ group: detail });
});

/** Preview a group from an invite code (used by the join screen). */
groupsRouter.get('/invite/:code', async (req, res) => {
  const code = normalizeInviteCode(String(req.params.code));
  if (!code) return res.status(404).json({ error: 'invite_not_found' });
  const [g] = await db
    .select({ id: groups.id, name: groups.name, currency: groups.currency, playerCount })
    .from(groups)
    .where(eq(groups.inviteCode, code))
    .limit(1);
  if (!g) return res.status(404).json({ error: 'invite_not_found' });
  const [member] = await db
    .select({ role: groupMembers.role })
    .from(groupMembers)
    .where(and(eq(groupMembers.groupId, g.id), eq(groupMembers.userId, req.user!.id)))
    .limit(1);
  res.json({ invite: { ...g, inviteCode: code, alreadyMember: Boolean(member) } });
});
