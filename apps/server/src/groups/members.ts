import { Router } from 'express';
import { and, eq, isNull } from 'drizzle-orm';
import { PLAYER_NAME_MAX, type InvitePreview } from '@shuffletally/shared';
import { db } from '../db/client';
import { claimEvents, groupMembers, groups, normalizeName, players } from '../db/schema';
import { config } from '../config';
import { requireUser } from '../auth/session';
import { hashPhone, normalizePhone } from '../auth/phone';
import { normalizeInviteCode } from './invite';

/**
 * Joining a group, claiming names (doc 02) and the admin tools around them.
 * Rules: names unique per group (case/space-insensitive), first come keeps it; a name with a
 * phone number saved by the admin can only be claimed by that number (and is claimed
 * automatically); other claims are instant, admins can undo them.
 */
export const membersRouter = Router();
membersRouter.use(requireUser);

const memberLimit = (plan: string) =>
  plan === 'forever' ? config.memberLimitForever : config.memberLimitFree;

function cleanPlayerName(input: unknown): string | null {
  const name = String(input ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  return name.length >= 1 && name.length <= PLAYER_NAME_MAX ? name : null;
}

/** "Ravi" is taken → suggest "Ravi 2", "Ravi 3", … */
function suggestName(name: string, taken: Set<string>): string {
  for (let i = 2; i < 100; i++) {
    const candidate = `${name.slice(0, PLAYER_NAME_MAX - 3)} ${i}`;
    if (!taken.has(normalizeName(candidate))) return candidate;
  }
  return name;
}

async function groupByCode(raw: string) {
  const code = normalizeInviteCode(raw);
  if (!code) return null;
  const [g] = await db.select().from(groups).where(eq(groups.inviteCode, code)).limit(1);
  return g ?? null;
}

async function isMember(groupId: string, userId: string) {
  const [m] = await db
    .select({ role: groupMembers.role })
    .from(groupMembers)
    .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, userId)))
    .limit(1);
  return m ?? null;
}

const uuidOk = (v: string) => /^[0-9a-f-]{36}$/i.test(v);

/** Preview + "Which one is you?" list. */
membersRouter.get('/invite/:code', async (req, res) => {
  const g = await groupByCode(String(req.params.code));
  if (!g) return res.status(404).json({ error: 'invite_not_found' });
  const me = req.user!;
  const list = await db
    .select()
    .from(players)
    .where(eq(players.groupId, g.id))
    .orderBy(players.createdAt);
  const preview: InvitePreview = {
    id: g.id,
    name: g.name,
    currency: g.currency as InvitePreview['currency'],
    inviteCode: g.inviteCode,
    playerCount: list.length,
    alreadyMember: Boolean(await isMember(g.id, me.id)),
    full: list.length >= memberLimit(g.plan),
    players: list.map((p) => ({
      id: p.id,
      displayName: p.displayName,
      claimed: p.userId !== null,
      reserved: p.userId === null && p.phoneHash !== null && p.phoneHash !== me.phoneHash,
      matchesMe: p.userId === null && p.phoneHash !== null && p.phoneHash === me.phoneHash,
    })),
  };
  res.json({ invite: preview });
});

/**
 * Join: claim an existing name ({ playerId }) or add yourself ({ newName }).
 * If the admin saved my phone number on a name, that name is claimed automatically.
 */
membersRouter.post('/invite/:code/join', async (req, res) => {
  const g = await groupByCode(String(req.params.code));
  if (!g) return res.status(404).json({ error: 'invite_not_found' });
  const me = req.user!;
  if (await isMember(g.id, me.id)) return res.json({ groupId: g.id, already: true });

  const list = await db.select().from(players).where(eq(players.groupId, g.id));
  const auto = list.find((p) => p.userId === null && p.phoneHash && p.phoneHash === me.phoneHash);
  const wanted = auto ? null : String(req.body?.playerId ?? '');

  // Claim an existing name.
  if (auto || wanted) {
    const target = auto ?? list.find((p) => p.id === wanted);
    if (!target) return res.status(404).json({ error: 'player_not_found' });
    if (target.userId) return res.status(409).json({ error: 'already_claimed' });
    if (target.phoneHash && target.phoneHash !== me.phoneHash) {
      return res.status(403).json({ error: 'claim_reserved' });
    }
    const claimed = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(players)
        .set({ userId: me.id, claimedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(players.id, target.id), isNull(players.userId)))
        .returning();
      if (!row) return null; // someone else claimed it a moment ago
      await tx.insert(groupMembers).values({ groupId: g.id, userId: me.id, role: 'member' });
      await tx.insert(claimEvents).values({
        groupId: g.id,
        playerId: row.id,
        userId: me.id,
        method: auto ? 'phone_auto' : 'manual',
      });
      return row;
    });
    if (!claimed) return res.status(409).json({ error: 'already_claimed' });
    return res.json({ groupId: g.id, playerId: claimed.id, auto: Boolean(auto) });
  }

  // Add myself as a new name.
  const name = cleanPlayerName(req.body?.newName);
  if (!name) return res.status(400).json({ error: 'invalid_name' });
  if (list.length >= memberLimit(g.plan)) return res.status(403).json({ error: 'group_full' });
  const taken = new Set(list.map((p) => p.normalizedName));
  if (taken.has(normalizeName(name))) {
    return res.status(409).json({ error: 'name_taken', suggestion: suggestName(name, taken) });
  }
  const created = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(players)
      .values({
        groupId: g.id,
        displayName: name,
        normalizedName: normalizeName(name),
        phoneHash: me.phoneHash,
        userId: me.id,
        claimedAt: new Date(),
      })
      .onConflictDoNothing()
      .returning();
    if (!row) return null;
    await tx.insert(groupMembers).values({ groupId: g.id, userId: me.id, role: 'member' });
    await tx
      .insert(claimEvents)
      .values({ groupId: g.id, playerId: row.id, userId: me.id, method: 'new' });
    return row;
  });
  if (!created) {
    return res.status(409).json({ error: 'name_taken', suggestion: suggestName(name, taken) });
  }
  res.status(201).json({ groupId: g.id, playerId: created.id });
});

async function requireAdmin(groupId: string, userId: string) {
  const m = await isMember(groupId, userId);
  return m?.role === 'admin';
}

/** Admin: add a player name (a guest), optionally with their phone number for auto-claim. */
membersRouter.post('/:id/players', async (req, res) => {
  const groupId = String(req.params.id);
  if (!uuidOk(groupId) || !(await requireAdmin(groupId, req.user!.id))) {
    return res.status(403).json({ error: 'admin_only' });
  }
  const name = cleanPlayerName(req.body?.displayName);
  if (!name) return res.status(400).json({ error: 'invalid_name' });

  let phoneHash: string | null = null;
  if (req.body?.phone) {
    const e164 = normalizePhone(req.body?.countryCode, req.body?.phone);
    if (!e164) return res.status(400).json({ error: 'invalid_phone' });
    phoneHash = hashPhone(e164);
  }

  const [g] = await db.select().from(groups).where(eq(groups.id, groupId)).limit(1);
  const list = await db.select().from(players).where(eq(players.groupId, groupId));
  if (list.length >= memberLimit(g.plan)) return res.status(403).json({ error: 'group_full' });
  const taken = new Set(list.map((p) => p.normalizedName));
  if (taken.has(normalizeName(name))) {
    return res.status(409).json({ error: 'name_taken', suggestion: suggestName(name, taken) });
  }
  if (phoneHash && list.some((p) => p.phoneHash === phoneHash)) {
    return res.status(409).json({ error: 'phone_in_group' });
  }
  const [row] = await db
    .insert(players)
    .values({ groupId, displayName: name, normalizedName: normalizeName(name), phoneHash })
    .onConflictDoNothing()
    .returning();
  if (!row)
    return res.status(409).json({ error: 'name_taken', suggestion: suggestName(name, taken) });
  res.status(201).json({ player: { id: row.id, displayName: row.displayName } });
});

/** Admin: undo a claim — the name goes back to the unclaimed list and that person leaves the group. */
membersRouter.post('/:id/players/:playerId/unclaim', async (req, res) => {
  const groupId = String(req.params.id);
  const playerId = String(req.params.playerId);
  const me = req.user!;
  if (!uuidOk(groupId) || !uuidOk(playerId) || !(await requireAdmin(groupId, me.id))) {
    return res.status(403).json({ error: 'admin_only' });
  }
  const [p] = await db
    .select()
    .from(players)
    .where(and(eq(players.id, playerId), eq(players.groupId, groupId)))
    .limit(1);
  if (!p || !p.userId) return res.status(404).json({ error: 'player_not_found' });
  if (p.userId === me.id) return res.status(400).json({ error: 'cannot_unclaim_self' });
  const target = await isMember(groupId, p.userId);
  if (target?.role === 'admin') return res.status(400).json({ error: 'cannot_unclaim_admin' });

  const claimedBy = p.userId;
  await db.transaction(async (tx) => {
    await tx
      .update(players)
      .set({ userId: null, claimedAt: null, updatedAt: new Date() })
      .where(eq(players.id, playerId));
    await tx
      .delete(groupMembers)
      .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, claimedBy)));
    await tx
      .update(claimEvents)
      .set({ undoneBy: me.id, undoneAt: new Date() })
      .where(
        and(
          eq(claimEvents.playerId, playerId),
          eq(claimEvents.userId, claimedBy),
          isNull(claimEvents.undoneAt),
        ),
      );
  });
  res.json({ ok: true });
});
