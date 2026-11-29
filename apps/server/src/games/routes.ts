import { Router, type Request } from 'express';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  PLAYER_LIMITS,
  RUMMY_VARIANTS,
  computeRummy,
  sanitizeRules,
  settleUp,
  validateRound,
  type GameDetail,
  type GameEvent,
  type GameSummary,
  type RummyGame,
  type RummyRules,
  type RummyVariant,
} from '@shuffletally/shared';
import { db } from '../db/client';
import {
  events,
  groupMembers,
  groups,
  players,
  sessionPlayers,
  sessions,
  settlements,
} from '../db/schema';
import { requireUser } from '../auth/session';

/** Games (sessions): start, score rounds, end, settle up. Any group member may score (doc 07). */
export const gamesRouter = Router();
gamesRouter.use(requireUser);

const RUMMY: RummyGame[] = ['rummy13', 'rummy7'];
const uuidOk = (v: string) => /^[0-9a-f-]{36}$/i.test(v);

async function membership(groupId: string, userId: string) {
  const [m] = await db
    .select({ role: groupMembers.role })
    .from(groupMembers)
    .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, userId)))
    .limit(1);
  return m ?? null;
}

const summaryCols = {
  id: sessions.id,
  gameType: sessions.gameType,
  variant: sessions.variant,
  tableLabel: sessions.tableLabel,
  currency: sessions.currency,
  status: sessions.status,
  startedAt: sessions.startedAt,
  endedAt: sessions.endedAt,
  playerCount: sql<number>`(select count(*)::int from session_players sp where sp.session_id = "sessions"."id")`,
};

/** Start a game in a group. Uses one free game on the free plan (doc 06). */
gamesRouter.post('/groups/:id/games', async (req, res) => {
  const groupId = String(req.params.id);
  const me = req.user!;
  if (!uuidOk(groupId) || !(await membership(groupId, me.id))) {
    return res.status(404).json({ error: 'not_found' });
  }
  const gameType = req.body?.gameType as RummyGame;
  const variant = req.body?.variant as RummyVariant;
  if (!RUMMY.includes(gameType)) return res.status(400).json({ error: 'game_not_available' });
  if (!RUMMY_VARIANTS[gameType].includes(variant)) {
    return res.status(400).json({ error: 'invalid_variant' });
  }
  const rules = sanitizeRules(req.body?.rules, gameType, variant);
  if (!rules) return res.status(400).json({ error: 'invalid_rules' });

  const playerIds: string[] = Array.isArray(req.body?.playerIds)
    ? [...new Set<string>(req.body.playerIds.map((v: unknown) => String(v)))]
    : [];
  const { min, max } = PLAYER_LIMITS[gameType];
  if (playerIds.length < min || playerIds.length > max) {
    return res.status(400).json({ error: 'player_count', min, max });
  }
  const groupPlayers = await db
    .select({ id: players.id })
    .from(players)
    .where(eq(players.groupId, groupId));
  const valid = new Set(groupPlayers.map((p) => p.id));
  if (!playerIds.every((id) => valid.has(id)))
    return res.status(400).json({ error: 'invalid_players' });

  // Same kind already running? Ask "join it or start Table 2?" (doc 07).
  const running = await db
    .select({ id: sessions.id, tableLabel: sessions.tableLabel })
    .from(sessions)
    .where(
      and(
        eq(sessions.groupId, groupId),
        eq(sessions.gameType, gameType),
        eq(sessions.status, 'live'),
      ),
    );
  if (running.length && req.body?.newTable !== true) {
    return res.status(409).json({ error: 'game_running', gameId: running[0].id });
  }

  const created = await db.transaction(async (tx) => {
    const [g] = await tx
      .update(groups)
      .set({
        freeGamesLeft: sql`case when ${groups.plan} = 'free' then ${groups.freeGamesLeft} - 1 else ${groups.freeGamesLeft} end`,
      })
      .where(
        and(eq(groups.id, groupId), sql`(${groups.plan} <> 'free' or ${groups.freeGamesLeft} > 0)`),
      )
      .returning({ currency: groups.currency });
    if (!g) return null;
    const [s] = await tx
      .insert(sessions)
      .values({
        groupId,
        gameType,
        variant,
        tableLabel: `Table ${running.length + 1}`,
        currency: g.currency,
        rulesSnapshot: rules,
        startedBy: me.id,
        scorekeeperUserId: me.id,
      })
      .returning({ id: sessions.id });
    await tx
      .insert(sessionPlayers)
      .values(playerIds.map((playerId, seat) => ({ sessionId: s.id, playerId, seat })));
    return s;
  });
  if (!created) return res.status(402).json({ error: 'no_free_games' });
  res.status(201).json({ game: { id: created.id } });
});

/** Games of a group: live first, then most recent. History is never locked (doc 06). */
gamesRouter.get('/groups/:id/games', async (req, res) => {
  const groupId = String(req.params.id);
  if (!uuidOk(groupId) || !(await membership(groupId, req.user!.id))) {
    return res.status(404).json({ error: 'not_found' });
  }
  const rows = await db
    .select(summaryCols)
    .from(sessions)
    .where(eq(sessions.groupId, groupId))
    .orderBy(desc(sql`${sessions.status} <> 'finished'`), desc(sessions.startedAt))
    .limit(100);
  res.json({ games: rows as unknown as GameSummary[] });
});

async function loadGame(req: Request) {
  const id = String(req.params.gameId);
  if (!uuidOk(id)) return null;
  const [s] = await db.select().from(sessions).where(eq(sessions.id, id)).limit(1);
  if (!s || !(await membership(s.groupId, req.user!.id))) return null;
  return s;
}

async function gameEvents(sessionId: string): Promise<GameEvent[]> {
  const rows = await db
    .select({
      id: events.id,
      type: events.type,
      payload: events.payload,
      createdAt: events.createdAt,
      userId: events.userId,
    })
    .from(events)
    .where(eq(events.sessionId, sessionId))
    .orderBy(asc(events.seq));
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }) as GameEvent);
}

async function seatOrder(sessionId: string) {
  return db
    .select({
      id: players.id,
      displayName: players.displayName,
      seat: sessionPlayers.seat,
      userId: players.userId,
    })
    .from(sessionPlayers)
    .innerJoin(players, eq(players.id, sessionPlayers.playerId))
    .where(eq(sessionPlayers.sessionId, sessionId))
    .orderBy(asc(sessionPlayers.seat));
}

/** When the scores say the game is over: mark finished and write the settle-up lines (once). */
async function finalizeIfDone(sessionId: string) {
  const [s] = await db.select().from(sessions).where(eq(sessions.id, sessionId)).limit(1);
  if (!s || s.status === 'finished') return;
  const ids = (await seatOrder(sessionId)).map((p) => p.id);
  const state = computeRummy(s.rulesSnapshot as RummyRules, ids, await gameEvents(sessionId));
  if (!state.finished) return;
  await db.transaction(async (tx) => {
    const [done] = await tx
      .update(sessions)
      .set({ status: 'finished', endedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(sessions.id, sessionId), inArray(sessions.status, ['live', 'paused'])))
      .returning({ id: sessions.id });
    if (!done) return; // someone else finished it a moment ago
    const lines = settleUp(state.nets);
    if (lines.length) {
      await tx.insert(settlements).values(
        lines.map((l) => ({
          sessionId,
          fromPlayerId: l.from,
          toPlayerId: l.to,
          amount: l.amount,
          currency: s.currency,
        })),
      );
    }
  });
}

/** Full game: rules, players, every event (the client replays them with the shared engine). */
gamesRouter.get('/games/:gameId', async (req, res) => {
  const s = await loadGame(req);
  if (!s) return res.status(404).json({ error: 'not_found' });
  const [g] = await db.select({ name: groups.name }).from(groups).where(eq(groups.id, s.groupId));
  const seats = await seatOrder(s.id);
  const lines = await db
    .select()
    .from(settlements)
    .where(eq(settlements.sessionId, s.id))
    .orderBy(desc(settlements.amount));
  const [summary] = await db.select(summaryCols).from(sessions).where(eq(sessions.id, s.id));
  const detail: GameDetail = {
    game: {
      ...(summary as unknown as GameSummary),
      groupId: s.groupId,
      groupName: g.name,
      rules: s.rulesSnapshot as RummyRules,
    },
    players: seats.map(({ id, displayName, seat }) => ({ id, displayName, seat })),
    events: await gameEvents(s.id),
    settlements: lines.map((l) => ({
      id: l.id,
      fromPlayerId: l.fromPlayerId,
      toPlayerId: l.toPlayerId,
      amount: l.amount,
      settled: l.settledAt !== null,
    })),
    myPlayerId: seats.find((p) => p.userId === req.user!.id)?.id ?? null,
  };
  res.json(detail);
});

/**
 * Add an event: round | void | rejoin | end. Idempotent on clientId, so a phone that was
 * offline can safely re-send everything it queued.
 */
gamesRouter.post('/games/:gameId/events', async (req, res) => {
  const s = await loadGame(req);
  if (!s) return res.status(404).json({ error: 'not_found' });
  const clientId = String(req.body?.clientId ?? '');
  if (!/^[A-Za-z0-9-]{8,64}$/.test(clientId))
    return res.status(400).json({ error: 'invalid_client_id' });

  const [dupe] = await db
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.sessionId, s.id), eq(events.clientId, clientId)))
    .limit(1);
  if (dupe) return res.json({ eventId: dupe.id, duplicate: true });
  if (s.status === 'finished') return res.status(409).json({ error: 'game_finished' });
  const type = String(req.body?.type);
  // Paused: nothing changes the scores until someone resumes. Ending is still allowed.
  if (s.status === 'paused' && !['resume', 'end', 'pause'].includes(type)) {
    return res.status(409).json({ error: 'game_paused' });
  }
  if (type === 'pause' || type === 'resume') {
    const target = type === 'pause' ? 'paused' : 'live';
    if (s.status === target) return res.json({ eventId: null, duplicate: true });
    const [row] = await db.transaction(async (tx) => {
      await tx
        .update(sessions)
        .set({ status: target, updatedAt: new Date() })
        .where(eq(sessions.id, s.id));
      return tx
        .insert(events)
        .values({
          sessionId: s.id,
          deviceId: String(req.body?.deviceId ?? 'unknown').slice(0, 64),
          clientId,
          userId: req.user!.id,
          type,
          payload: {},
        })
        .onConflictDoNothing()
        .returning({ id: events.id });
    });
    return res.status(201).json({ eventId: row?.id ?? null });
  }

  const rules = s.rulesSnapshot as RummyRules;
  const ids = (await seatOrder(s.id)).map((p) => p.id);
  const past = await gameEvents(s.id);
  const state = computeRummy(rules, ids, past);
  const payload = req.body?.payload ?? {};

  if (type === 'round') {
    const err = validateRound(rules, ids, state, payload);
    if (err) return res.status(400).json({ error: err });
  } else if (type === 'void') {
    const target = past.find((e) => e.id === payload.eventId);
    if (!target || target.type !== 'round') return res.status(400).json({ error: 'invalid_void' });
    if (past.some((e) => e.type === 'void' && e.payload.eventId === target.id)) {
      return res.json({ eventId: null, duplicate: true });
    }
  } else if (type === 'rejoin') {
    if (state.rejoinScore === null || !state.out.includes(String(payload.playerId))) {
      return res.status(400).json({ error: 'rejoin_not_allowed' });
    }
  } else if (type !== 'end') {
    return res.status(400).json({ error: 'invalid_event' });
  }

  const [row] = await db
    .insert(events)
    .values({
      sessionId: s.id,
      deviceId: String(req.body?.deviceId ?? 'unknown').slice(0, 64),
      clientId,
      userId: req.user!.id,
      type,
      payload: type === 'end' ? {} : payload,
    })
    .onConflictDoNothing()
    .returning({ id: events.id });
  await finalizeIfDone(s.id);
  res.status(201).json({ eventId: row?.id ?? null });
});

/** Tick / untick a settle-up line. */
gamesRouter.post('/games/:gameId/settlements/:lineId', async (req, res) => {
  const s = await loadGame(req);
  const lineId = String(req.params.lineId);
  if (!s || !uuidOk(lineId)) return res.status(404).json({ error: 'not_found' });
  const settled = req.body?.settled === true;
  const [row] = await db
    .update(settlements)
    .set({ settledAt: settled ? new Date() : null, settledBy: settled ? req.user!.id : null })
    .where(and(eq(settlements.id, lineId), eq(settlements.sessionId, s.id)))
    .returning({ id: settlements.id });
  if (!row) return res.status(404).json({ error: 'not_found' });
  res.json({ ok: true });
});
