import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  BJ_OUTCOMES,
  ENGINES,
  bjAmount,
  settleUp,
  teamsOf,
  type AnyEvent,
  type BjOutcome,
  type BlackjackRules,
  type BlackjackState,
  type GameDetail,
  type GamePlayer,
  type Currency,
  type GameType,
  POKER_DEFAULTS,
  type PokerRules,
  type PokerState,
  type SpadesRules,
  type SpadesState,
  type BridgeState,
  type Strain,
  STRAINS,
  bridgeScore,
  type Rummy21Rules,
  type Rummy21State,
  RUMMY21_BONUS_PRESETS,
} from '@shuffletally/shared';
import { api, type Me } from '../lib/api';
import { asGameEvents, type PendingEvent } from '../lib/outbox';
import { formatAmount, signed, toMajor, toMinor } from '../lib/money';
import { clock, duration, playedMs, timeOfDay } from '../lib/time';
import { TopBar } from '../components/TopBar';
import { Footer } from '../components/Footer';
import { RulesLink } from '../components/RulesLink';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { AddButton, Sheet } from '../components/Sheet';

export interface BoardProps {
  me: Me;
  onSignOut: () => void;
  detail: GameDetail<Record<string, unknown>, AnyEvent>;
  queued: PendingEvent[];
  offline: boolean;
  rejected: string | null;
  now: number;
  viewers: number;
  add: (type: string, payload: Record<string, unknown>) => void;
  undo: (eventId: string) => void;
  refresh: () => Promise<void>;
}

/** Poker (cash game), Blackjack (bank) and Spades (partners). Same page order as Rummy. */
export function TableBoard(props: BoardProps) {
  const { me, onSignOut, detail, queued, offline, rejected, now, viewers, add, undo, refresh } =
    props;
  const { t } = useTranslation();
  const { game, players } = detail;
  const gameType = game.gameType as GameType;
  const engine = ENGINES[gameType];
  const cur = game.currency;
  const ids = useMemo(() => players.map((p) => p.id), [players]);
  const names = Object.fromEntries(players.map((p) => [p.id, p.displayName]));
  const events = useMemo(
    () => [...detail.events, ...(asGameEvents(queued) as unknown as AnyEvent[])],
    [detail.events, queued],
  );
  const state = engine.compute(game.rules, ids, events);
  const finished = state.finished as boolean;
  const nets = state.nets as Record<string, number>;
  const [sheet, setSheet] = useState<
    'rebuy' | 'cashout' | 'cashoutOne' | 'history' | 'hand' | null
  >(null);
  /** Player the poker rebuy / cash-out sheet is for. */
  const [pokerFor, setPokerFor] = useState<string | null>(null);
  /** Poker: the one player whose actions are showing. */
  const [openPlayer, setOpenPlayer] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'undo' | 'end' | null>(null);
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [copied, setCopied] = useState(false);

  const paused = queued.reduce(
    (p, q) => (q.type === 'pause' ? true : q.type === 'resume' ? false : p),
    game.status === 'paused',
  );
  const played = playedMs(game.startedAt, events as never, game.endedAt, now);

  // Last score event still counting (for Undo).
  const voided = new Set(
    events.filter((e) => e.type === 'void').map((e) => String(e.payload.eventId)),
  );
  const scoreEvents = events.filter(
    (e) => engine.scoreEvents.includes(e.type) && !voided.has(e.id),
  );
  const last = scoreEvents[scoreEvents.length - 1];
  const count = scoreEvents.length;
  const endBlock = finished ? null : (engine.canEnd?.(game.rules, ids, state) ?? null);
  const endPreview = finished
    ? []
    : settleUp(
        engine.compute(game.rules, ids, [
          ...events,
          { id: 'preview-end', type: 'end', payload: {} },
        ]).nets,
      );

  const lines = finished
    ? detail.settlements.length || game.status === 'finished'
      ? detail.settlements.map((l) => ({ ...l, from: l.fromPlayerId, to: l.toPlayerId }))
      : settleUp(nets).map((l, i) => ({ ...l, id: `preview-${i}`, settled: false }))
    : [];

  async function toggleLine(id: string, settled: boolean) {
    if (id.startsWith('preview-')) return;
    setTicks((x) => ({ ...x, [id]: settled }));
    try {
      await api(`/games/${game.id}/settlements/${id}`, { settled });
      await refresh();
    } finally {
      setTicks((x) => {
        const n = { ...x };
        delete n[id];
        return n;
      });
    }
  }

  async function share() {
    const head = `🃏 ${game.groupName} · ${t(`games.${gameType}`)}`;
    const body = lines.length
      ? lines
          .map((l) => `${names[l.from]} → ${names[l.to]} ${formatAmount(l.amount, cur)}`)
          .join('\n')
      : t('settle.nothing');
    const text = `${head}\n${t('settle.title')}:\n${body}\n${t('legal.noMoney')}`;
    if (navigator.share) await navigator.share({ text }).catch(() => undefined);
    else {
      await navigator.clipboard?.writeText(text).catch(() => undefined);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }

  const unit = t(`table.unit.${gameType}`, { count });
  // Poker: when each player last cashed out (for "Left 9:42 PM" and ordering).
  const leftAt: Record<string, string | undefined> = {};
  if (gameType === 'poker')
    for (const e of scoreEvents)
      if (e.type === 'cashout') leftAt[String(e.payload.playerId)] = e.createdAt;
      else if (e.type === 'buyin') delete leftAt[String(e.payload.playerId)];
  const poker = state as PokerState;
  const pr = { ...POKER_DEFAULTS, ...(game.rules as object) } as PokerRules;
  const rebuysClosed = gameType === 'poker' && closedAt(pr.rebuyUntil, game.startedAt, now);
  const ordered = finished
    ? [...players].sort((a, b) => nets[b.id] - nets[a.id])
    : gameType === 'poker'
      ? [
          ...players.filter((p) => poker.cashOut[p.id] == null),
          ...players
            .filter((p) => poker.cashOut[p.id] != null)
            .sort((a, b) => String(leftAt[a.id]).localeCompare(String(leftAt[b.id]))),
        ]
      : players;

  return (
    <main className="page">
      <TopBar me={me} onSignOut={onSignOut} back={`/groups/${game.groupId}`} />

      <header className="stack tight">
        <div className="row">
          <h2 className="heading">{t(`games.${gameType}`)}</h2>
          <RulesLink className="rules-link" game={gameType}>
            ⓘ {t('rulebook.open')}
          </RulesLink>
        </div>
        <p className="muted">
          {game.groupName} · {game.tableLabel} ·{' '}
          {finished
            ? t('board.finished')
            : t(`table.subtitle.${gameType}`, {
                n: count + 1,
                style: t(`pokerStyle.${pr.style ?? 'holdem'}`),
              })}
        </p>
        <p className={`sync${queued.length ? ' waiting' : ''}`} role="status">
          {queued.length
            ? t(offline ? 'board.unsyncedOffline' : 'board.unsynced', { count: queued.length })
            : t('board.saved')}
        </p>
        {rejected && <p className="error">{t(`errors.${rejected}`, t('errors.network'))}</p>}
      </header>

      <div
        className={`live-bar${finished ? ' done' : paused ? ' paused' : ''}`}
        role="timer"
        aria-live="off"
      >
        {finished ? (
          <span>
            {t('board.played', { time: duration(played), start: timeOfDay(game.startedAt) })}
          </span>
        ) : (
          <>
            <span className="live-dot" aria-hidden="true" />
            <strong>{paused ? t('board.pausedShort') : t('board.live')}</strong>
            <span className="muted">
              · {t('board.started', { time: timeOfDay(game.startedAt) })}
            </span>
            {viewers > 1 && (
              <span className="muted viewers">· {t('table.watching', { count: viewers })}</span>
            )}
            <span className="clock">{clock(played)}</span>
          </>
        )}
      </div>

      {!finished && (
        <section className="stack">
          {paused ? (
            <div className="notice paused" role="status">
              <p>
                <strong>{t('board.pausedTitle')}</strong> {t('board.pausedHelp')}
              </p>
              <button className="btn primary" type="button" onClick={() => add('resume', {})}>
                ▶ {t('board.resume')}
              </button>
            </div>
          ) : (
            <div className="card in-round">
              {gameType === 'poker' && (
                <PokerSummary rules={pr} state={poker} cur={cur} closed={rebuysClosed} />
              )}
              {gameType === 'blackjack' && (
                <>
                  <span className="section-title">
                    {t('table.bankIs', {
                      name: names[(game.rules as unknown as BlackjackRules).bankPlayerId],
                    })}
                  </span>
                  <AddButton
                    label={t('table.addHand', { n: count + 1 })}
                    onClick={() => setSheet('hand')}
                  />
                </>
              )}
              {gameType === 'bridge' && <BridgeNext state={state as BridgeState} names={names} />}
              {gameType === 'bridge' && (
                <AddButton
                  label={t('table.addDeal', { n: count + 1 })}
                  onClick={() => setSheet('hand')}
                />
              )}
              {gameType === 'rummy21' && (
                <>
                  <span className="section-title">{t('table.r21Hint')}</span>
                  <AddButton
                    label={t('board.addScores', { n: count + 1 })}
                    onClick={() => setSheet('hand')}
                  />
                </>
              )}
              {gameType === 'spades' && (
                <>
                  <span className="section-title">
                    {t('table.toWin', { n: (game.rules as unknown as SpadesRules).target })}
                  </span>
                  <AddButton
                    label={t('table.addHand', { n: count + 1 })}
                    onClick={() => setSheet('hand')}
                  />
                </>
              )}
            </div>
          )}
          <div className="row">
            <button
              className="btn link"
              type="button"
              disabled={!last || paused}
              onClick={() => setConfirm('undo')}
            >
              ↶ {t('table.undo')}
            </button>
            {!paused && (
              <button className="btn link" type="button" onClick={() => add('pause', {})}>
                {t('board.pause')}
              </button>
            )}
            <button className="btn link danger" type="button" onClick={() => setConfirm('end')}>
              {t('board.end')}
            </button>
          </div>
        </section>
      )}

      <section className="stack">
        <h3 className="section-title tally-title">
          {finished ? t('board.finalTally') : t('board.theTally')}
          <span className="muted"> · {t('table.after', { unit })}</span>
        </h3>
        {gameType === 'spades' && <SpadesTeams state={state as SpadesState} names={names} />}
        {gameType === 'bridge' && <BridgeTeams state={state as BridgeState} names={names} />}
        {ordered.map((p) =>
          gameType === 'poker' ? (
            <PokerCard
              key={p.id}
              name={p.displayName}
              isMe={p.id === detail.myPlayerId}
              pid={p.id}
              rules={pr}
              state={poker}
              finalNet={finished ? nets[p.id] : null}
              winner={state.winnerId === p.id}
              leftAt={leftAt[p.id]}
              cur={cur}
              locked={paused || finished}
              rebuysClosed={rebuysClosed}
              onRebuy={(amount) => add('buyin', { playerId: p.id, amount })}
              onOtherAmount={() => {
                setPokerFor(p.id);
                setSheet('rebuy');
              }}
              onCashOut={() => {
                setPokerFor(p.id);
                setSheet('cashoutOne');
              }}
              onHistory={() => {
                setPokerFor(p.id);
                setSheet('history');
              }}
              open={openPlayer === p.id}
              onToggle={() => setOpenPlayer(openPlayer === p.id ? null : p.id)}
            />
          ) : (
            <div
              key={p.id}
              className={`card player-card${state.winnerId === p.id ? ' winner' : ''}`}
            >
              <div className="row">
                <span>
                  <strong>{p.displayName}</strong>
                  {p.id === detail.myPlayerId && (
                    <span className="muted small"> · {t('groups.you')}</span>
                  )}
                  {gameType === 'blackjack' &&
                    p.id === (game.rules as unknown as BlackjackRules).bankPlayerId && (
                      <span className="badge"> {t('table.bank')}</span>
                    )}
                  {gameType === 'spades' && (
                    <span className="muted small">
                      {' '}
                      ·{' '}
                      {t('table.team', {
                        team: (state as SpadesState).teams.A.includes(p.id) ? 'A' : 'B',
                      })}
                    </span>
                  )}
                  {gameType === 'bridge' && (
                    <span className="muted small">
                      {' '}
                      ·{' '}
                      {(state as BridgeState).teams.A.includes(p.id)
                        ? t('table.ns')
                        : t('table.ew')}
                    </span>
                  )}
                </span>
                <span
                  className={`total net ${nets[p.id] > 0 ? 'up' : nets[p.id] < 0 ? 'down' : ''}`}
                >
                  {signed(nets[p.id], cur)}
                </span>
              </div>
            </div>
          ),
        )}
      </section>

      {finished && (
        <section className="stack">
          <h3 className="section-title">{t('settle.title')}</h3>
          {lines.length === 0 && <p className="muted">{t('settle.nothing')}</p>}
          {lines.map((l) => (
            <label key={l.id} className="card settle-line">
              <input
                type="checkbox"
                checked={ticks[l.id] ?? l.settled}
                disabled={l.id.startsWith('preview-')}
                onChange={(e) => toggleLine(l.id, e.target.checked)}
              />
              <span className="grow">
                {names[l.from]} → {names[l.to]}
              </span>
              <strong>{formatAmount(l.amount, cur)}</strong>
            </label>
          ))}
          {lines.length > 0 && <p className="fine">{t('settle.help', { n: lines.length })}</p>}
          <button className="btn primary" type="button" onClick={share}>
            {copied ? t('groups.copied') : t('settle.share')}
          </button>
          <Link className="btn secondary as-link" to={`/groups/${game.groupId}`}>
            {t('board.backToGroup')}
          </Link>
        </section>
      )}

      {gameType === 'blackjack' && (state as BlackjackState).hands.length > 0 && (
        <History
          title={t('table.hands')}
          players={players}
          rows={[...(state as BlackjackState).hands].reverse().map((h) => ({
            key: h.eventId,
            n: h.number,
            cells: Object.fromEntries(
              Object.entries(h.results).map(([pid, r]) => [
                pid,
                r.outcome === 'out' ? '—' : `${t(`bj.${r.outcome}`)} ${signed(r.amount, cur)}`,
              ]),
            ),
          }))}
        />
      )}
      {gameType === 'rummy21' && (state as Rummy21State).rounds.length > 0 && (
        <History
          title={t('board.rounds')}
          players={players}
          rows={[...(state as Rummy21State).rounds].reverse().map((r) => ({
            key: r.eventId,
            n: r.number,
            cells: Object.fromEntries(
              ids.map((pid) => [
                pid,
                (r.winnerId === pid ? '★ 0' : String(r.points[pid] ?? '—')) +
                  (r.dropped.includes(pid) ? ` ${t('table.r21DropMark')}` : '') +
                  (r.bonus[pid] ? ` · +${r.bonus[pid]}` : ''),
              ]),
            ),
          }))}
        />
      )}
      {gameType === 'bridge' && (state as BridgeState).hands.length > 0 && (
        <BridgeHistory state={state as BridgeState} names={names} />
      )}
      {gameType === 'spades' && (state as SpadesState).hands.length > 0 && (
        <History
          title={t('table.hands')}
          players={players}
          rows={[...(state as SpadesState).hands].reverse().map((h) => ({
            key: h.eventId,
            n: h.number,
            cells: Object.fromEntries(
              ids.map((pid) => [
                pid,
                `${h.tricks[pid]}/${h.bids[pid] === 0 ? t('table.nil') : h.bids[pid]}`,
              ]),
            ),
          }))}
        />
      )}

      {confirm === 'undo' && last && (
        <ConfirmDialog
          title={t('table.undoTitle')}
          confirmLabel={t('board.undo')}
          danger
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            setConfirm(null);
            undo(last.id);
          }}
        >
          <p>{describe(last, names, cur, t)}</p>
          <p className="fine">{t('confirm.undoNote')}</p>
        </ConfirmDialog>
      )}

      {confirm === 'end' && (
        <ConfirmDialog
          title={t('confirm.endTitle')}
          confirmLabel={
            endBlock === 'count_off'
              ? t('table.recount')
              : endBlock
                ? t('table.cashOutFirst')
                : t('confirm.endButton')
          }
          danger={!endBlock}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            setConfirm(null);
            if (endBlock) setSheet('cashout');
            else add('end', {});
          }}
          extra={
            paused
              ? undefined
              : {
                  label: t('confirm.pauseInstead'),
                  onClick: () => {
                    setConfirm(null);
                    add('pause', {});
                  },
                }
          }
        >
          {endBlock ? (
            <p>{t(`errors.${endBlock}`)}</p>
          ) : (
            <>
              <p>{t('board.endHelp')}</p>
              {endPreview.length ? (
                <ul className="confirm-list">
                  {endPreview.map((l, i) => (
                    <li key={i}>
                      {names[l.from]} → {names[l.to]} <strong>{formatAmount(l.amount, cur)}</strong>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">{t('settle.nothing')}</p>
              )}
              <p className="fine">{t('confirm.endNote')}</p>
            </>
          )}
        </ConfirmDialog>
      )}

      {sheet === 'rebuy' && (
        <RebuySheet
          rules={pr}
          players={players}
          initial={pokerFor}
          cur={cur}
          onCancel={() => setSheet(null)}
          onSave={(pid, amount) => {
            setSheet(null);
            add('buyin', { playerId: pid, amount });
          }}
        />
      )}
      {sheet === 'cashout' && (
        <CashOutSheet
          rules={pr}
          state={poker}
          players={
            // Recount: when everyone has left, let the scorekeeper fix anyone's final chips.
            players.some((p) => poker.cashOut[p.id] == null)
              ? players.filter((p) => poker.cashOut[p.id] == null)
              : players
          }
          cur={cur}
          onCancel={() => setSheet(null)}
          onSave={(amounts) => {
            setSheet(null);
            for (const [pid, amount] of Object.entries(amounts))
              add('cashout', { playerId: pid, amount });
          }}
        />
      )}
      {sheet === 'history' && pokerFor && (
        <PlayerHistorySheet
          name={names[pokerFor]}
          buyIn={(game.rules as unknown as PokerRules).buyIn}
          startedAt={game.startedAt}
          entries={scoreEvents.filter((e) => String(e.payload.playerId) === pokerFor)}
          cur={cur}
          locked={finished}
          onRemove={(id) => undo(id)}
          onCancel={() => setSheet(null)}
        />
      )}
      {sheet === 'cashoutOne' && pokerFor && (
        <CashOutOneSheet
          rules={pr}
          name={names[pokerFor]}
          boughtIn={poker.boughtIn[pokerFor]}
          current={
            poker.cashOut[pokerFor] == null
              ? null
              : poker.cashOut[pokerFor]! - poker.banked[pokerFor]
          }
          banked={poker.banked[pokerFor]}
          cur={cur}
          onCancel={() => setSheet(null)}
          onSave={(amount) => {
            setSheet(null);
            add('cashout', { playerId: pokerFor, amount });
          }}
        />
      )}
      {sheet === 'hand' && gameType === 'blackjack' && (
        <BlackjackSheet
          rules={game.rules as unknown as BlackjackRules}
          players={players}
          n={count + 1}
          cur={cur}
          onCancel={() => setSheet(null)}
          onSave={(results) => {
            setSheet(null);
            add('hand', { results });
          }}
        />
      )}
      {sheet === 'hand' && gameType === 'rummy21' && (
        <Rummy21Sheet
          rules={game.rules as unknown as Rummy21Rules}
          players={players}
          n={count + 1}
          onCancel={() => setSheet(null)}
          onSave={(payload) => {
            setSheet(null);
            add('round', payload);
          }}
        />
      )}
      {sheet === 'hand' && gameType === 'bridge' && (
        <BridgeSheet
          state={state as BridgeState}
          players={players}
          onCancel={() => setSheet(null)}
          onSave={(payload) => {
            setSheet(null);
            add('hand', payload);
          }}
        />
      )}
      {sheet === 'hand' && gameType === 'spades' && (
        <SpadesSheet
          players={players}
          ids={ids}
          n={count + 1}
          onCancel={() => setSheet(null)}
          onSave={(bids, tricks) => {
            setSheet(null);
            add('hand', { bids, tricks });
          }}
        />
      )}
      <Footer game={gameType} />
    </main>
  );
}

type T = ReturnType<typeof useTranslation>['t'];

function describe(e: AnyEvent, names: Record<string, string>, cur: Currency, t: T): string {
  if (e.type === 'buyin')
    return t('table.undoRebuy', {
      name: names[e.payload.playerId],
      amount: formatAmount(e.payload.amount, cur),
    });
  if (e.type === 'cashout')
    return t('table.undoCashout', {
      name: names[e.payload.playerId],
      amount: formatAmount(e.payload.amount, cur),
    });
  return t('table.undoHand');
}

/* ---------- Poker ---------- */

/** Poker: rebuys close at a local "HH:MM" on the night the game started (or the next morning). */
function closedAt(until: string | null, startedAt: string, now: number): boolean {
  if (!until) return false;
  const start = new Date(startedAt);
  const [h, m] = until.split(':').map(Number);
  const close = new Date(start);
  close.setHours(h, m, 0, 0);
  if (close.getTime() <= start.getTime()) close.setDate(close.getDate() + 1);
  return now >= close.getTime();
}

/** Final chips are typed in chips when the table uses chips per buy-in, else in money. */
const fmtHHMM = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
};

function chipConv(rules: PokerRules, cur: Currency) {
  const cpb = rules.chipsPerBuyIn;
  return {
    chips: cpb > 0,
    toInput: (minor: number) =>
      cpb > 0 ? String(Math.round((minor * cpb) / rules.buyIn)) : String(toMajor(minor, cur)),
    fromInput: (v: string) =>
      cpb > 0 ? Math.round((Number(v.replace(/[, ]/g, '')) * rules.buyIn) / cpb) : toMinor(v, cur),
  };
}

function PokerSummary({
  rules,
  state,
  cur,
  closed,
}: {
  rules: PokerRules;
  state: PokerState;
  cur: Currency;
  closed: boolean;
}) {
  const { t } = useTranslation();
  const ids = Object.keys(state.boughtIn);
  const playing = ids.filter((id) => state.cashOut[id] == null);
  const inPlay = playing.reduce((a, id) => a + state.boughtIn[id], 0);
  return (
    <>
      <div className="stat-row">
        <div className="stat">
          <span className="stat-value">{formatAmount(inPlay, cur)}</span>
          <span className="stat-label">{t('table.statInPlay')}</span>
        </div>
        <div className="stat">
          <span className="stat-value">{formatAmount(rules.buyIn, cur)}</span>
          <span className="stat-label">{t('table.statBuyIn')}</span>
        </div>
        <div className="stat">
          <span className="stat-value">
            {playing.length}
            <span className="stat-of">/{ids.length}</span>
          </span>
          <span className="stat-label">{t('table.statPlaying')}</span>
        </div>
      </div>
      <p className="small house-line">
        {[
          t(`pokerStyle.${rules.style ?? 'holdem'}`),
          rules.blinds && t('table.blinds', { blinds: rules.blinds }),
          rules.chipsPerBuyIn > 0 &&
            t('table.chipsPer', {
              chips: rules.chipsPerBuyIn.toLocaleString(),
              amount: formatAmount(rules.buyIn, cur),
            }),
          rules.allowRebuy &&
            rules.maxRebuys > 0 &&
            t('table.maxRebuysShort', { count: rules.maxRebuys }),
          rules.allowRebuy &&
            rules.rebuyUntil &&
            t(closed ? 'table.rebuysClosed' : 'table.rebuysUntil', {
              time: fmtHHMM(rules.rebuyUntil),
            }),
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {rules.notes && <p className="small house-notes">“{rules.notes}”</p>}
      <p className="fine">{t('table.pokerHint')}</p>
    </>
  );
}

/** One poker player: rebuy and cash out right on their card; players who left sit at the bottom. */
function PokerCard({
  name,
  isMe,
  pid,
  rules,
  state,
  finalNet,
  winner,
  leftAt,
  cur,
  locked,
  onRebuy,
  onOtherAmount,
  onCashOut,
  onHistory,
  open,
  onToggle,
  rebuysClosed,
}: {
  rebuysClosed: boolean;
  name: string;
  isMe: boolean;
  pid: string;
  rules: PokerRules;
  state: PokerState;
  finalNet: number | null;
  winner: boolean;
  leftAt?: string;
  cur: Currency;
  locked: boolean;
  onRebuy: (amount: number) => void;
  onOtherAmount: () => void;
  onCashOut: () => void;
  onHistory: () => void;
  open: boolean;
  onToggle: () => void;
}) {
  const { t } = useTranslation();
  const out = state.cashOut[pid];
  const left = out != null;
  const own = left ? out - state.boughtIn[pid] : 0;
  const shown = finalNet ?? (left ? own : null);
  const rebuyBlock = !rules.allowRebuy
    ? 'table.noRebuys'
    : rules.maxRebuys && state.rebuys[pid] >= rules.maxRebuys
      ? 'table.rebuyLimitHit'
      : rebuysClosed
        ? 'table.rebuysClosedShort'
        : null;
  const canRebuy = rebuyBlock === null;
  return (
    <div
      className={`card player-card poker${left && finalNet === null ? ' left' : ''}${winner ? ' winner' : ''}`}
    >
      <button
        type="button"
        className="card-toggle"
        aria-expanded={open}
        disabled={locked}
        onClick={onToggle}
      >
        <span className="grow">
          <span className="name-line">
            <strong>{name}</strong>
            {isMe && <span className="muted small"> · {t('groups.you')}</span>}
            {left && finalNet === null && <span className="badge out"> {t('table.left')}</span>}
          </span>
          <span className="small muted sub-line">
            {left
              ? leftAt && finalNet === null
                ? t('table.leftAt', { time: timeOfDay(leftAt), amount: formatAmount(out, cur) })
                : t('table.cashedOut', { amount: formatAmount(out, cur) })
              : t('table.inFor', {
                  amount: formatAmount(state.boughtIn[pid], cur),
                  count: state.buyIns[pid],
                })}
          </span>
        </span>
        {shown === null ? (
          <span className="total">{formatAmount(state.boughtIn[pid], cur)}</span>
        ) : (
          <span className={`total net ${shown > 0 ? 'up' : shown < 0 ? 'down' : ''}`}>
            {signed(shown, cur)}
          </span>
        )}
        {!locked && (
          <span className={`chev${open ? ' open' : ''}`} aria-hidden="true">
            ⌄
          </span>
        )}
      </button>
      {!locked && open && (
        <div className="card-actions">
          {left ? (
            <>
              <button
                className="btn small secondary"
                type="button"
                onClick={() => onRebuy(rules.buyIn)}
              >
                {t('table.backIn', { amount: formatAmount(rules.buyIn, cur) })}
              </button>
              <button className="btn small link" type="button" onClick={onCashOut}>
                {t('table.fixAmount')}
              </button>
              <button className="btn small link" type="button" onClick={onHistory}>
                {t('table.history')}
              </button>
            </>
          ) : (
            <>
              {!canRebuy && <span className="small muted">{t(rebuyBlock!)}</span>}
              {canRebuy && (
                <>
                  <button
                    className="btn small outline"
                    type="button"
                    aria-label={t('table.rebuyFor', {
                      name,
                      amount: formatAmount(rules.buyIn, cur),
                    })}
                    onClick={() => onRebuy(rules.buyIn)}
                  >
                    ＋ {formatAmount(rules.buyIn, cur)}
                  </button>
                  <button className="btn small link" type="button" onClick={onOtherAmount}>
                    {t('table.otherAmount')}
                  </button>
                </>
              )}
              <button className="btn small link" type="button" onClick={onHistory}>
                {t('table.history')}
              </button>
              <button className="btn small secondary push-right" type="button" onClick={onCashOut}>
                {t('table.cashOut')}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Every buy-in and cash-out for one player; any of them can be removed (fixes a wrong tap). */
function PlayerHistorySheet({
  name,
  buyIn,
  startedAt,
  entries,
  cur,
  locked,
  onRemove,
  onCancel,
}: {
  name: string;
  buyIn: number;
  startedAt: string;
  entries: AnyEvent[];
  cur: Currency;
  locked: boolean;
  onRemove: (eventId: string) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [asking, setAsking] = useState<string | null>(null);
  return (
    <Sheet
      title={t('table.historyTitle', { name })}
      onCancel={onCancel}
      closeLabel={t('common.done')}
    >
      <ul className="stack tight history-list">
        <li className="card history-row">
          <span className="grow">
            {t('table.firstBuyIn', { amount: formatAmount(buyIn, cur) })}
          </span>
          <span className="fine">{timeOfDay(startedAt)}</span>
        </li>
        {entries.map((e) => (
          <li key={e.id} className="card history-row">
            <span className="grow">
              {e.type === 'buyin'
                ? t('table.entryRebuy', { amount: formatAmount(Number(e.payload.amount), cur) })
                : t('table.entryCashout', { amount: formatAmount(Number(e.payload.amount), cur) })}
            </span>
            {e.createdAt && <span className="fine">{timeOfDay(e.createdAt)}</span>}
            {!locked &&
              (asking === e.id ? (
                <span className="row tight">
                  <button className="btn small link" type="button" onClick={() => setAsking(null)}>
                    {t('common.cancel')}
                  </button>
                  <button
                    className="btn small danger-fill"
                    type="button"
                    onClick={() => {
                      setAsking(null);
                      onRemove(e.id);
                      onCancel(); // back to the table; the tally updates right away
                    }}
                  >
                    {t('table.remove')}
                  </button>
                </span>
              ) : (
                <button
                  className="btn small link danger"
                  type="button"
                  onClick={() => setAsking(e.id)}
                >
                  {t('table.remove')}
                </button>
              ))}
          </li>
        ))}
      </ul>
      {entries.length === 0 && <p className="muted small">{t('table.noEntries')}</p>}
      <p className="fine">{t('table.historyHelp')}</p>
    </Sheet>
  );
}

function CashOutOneSheet({
  rules,
  name,
  boughtIn,
  current,
  banked,
  cur,
  onSave,
  onCancel,
}: {
  rules: PokerRules;
  name: string;
  boughtIn: number;
  current: number | null;
  banked: number;
  cur: Currency;
  onSave: (amount: number) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const conv = chipConv(rules, cur);
  const [v, setV] = useState(current == null ? '' : conv.toInput(current));
  const amount = v === '' ? null : conv.fromInput(v);
  return (
    <Sheet title={t('table.cashOutName', { name })} onCancel={onCancel}>
      <label className="rule-row">
        <span>
          {t(conv.chips ? 'table.chipsLeftCount' : 'table.chipsLeft')}
          <span className="muted small">
            {' '}
            · {t('table.in', { amount: formatAmount(boughtIn, cur) })}
          </span>
        </span>
        <input
          className="num"
          inputMode="decimal"
          autoFocus
          aria-label={t('table.chipsFor', { name })}
          value={v}
          onChange={(e) => setV(e.target.value)}
        />
      </label>
      {amount !== null && conv.chips && (
        <p className="small muted">{t('table.worth', { amount: formatAmount(amount, cur) })}</p>
      )}
      {amount !== null && (
        <p
          className={`net ${amount + banked - boughtIn > 0 ? 'up' : amount + banked - boughtIn < 0 ? 'down' : ''}`}
        >
          {signed(amount + banked - boughtIn, cur)}
        </p>
      )}
      {banked > 0 && (
        <p className="small muted">
          {t('table.earlierCashOut', { amount: formatAmount(banked, cur) })}
        </p>
      )}
      <p className="fine">{t('table.cashOutOneHelp')}</p>
      <button
        className="btn primary"
        type="button"
        disabled={amount === null || amount < 0}
        onClick={() => amount !== null && onSave(amount)}
      >
        {t('table.saveCashOutOne')}
      </button>
    </Sheet>
  );
}

function RebuySheet({
  rules,
  players,
  initial,
  cur,
  onSave,
  onCancel,
}: {
  rules: PokerRules;
  players: GamePlayer[];
  initial: string | null;
  cur: Currency;
  onSave: (pid: string, amount: number) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [pid, setPid] = useState<string | null>(initial);
  const [amount, setAmount] = useState(String(toMajor(rules.buyIn, cur)));
  const minor = toMinor(amount || 0, cur);
  return (
    <Sheet
      title={
        initial
          ? t('table.rebuyName', { name: players.find((p) => p.id === initial)?.displayName })
          : t('table.rebuy')
      }
      onCancel={onCancel}
    >
      {!initial && (
        <>
          <h3 className="step-title">{t('table.whoRebuys')}</h3>
          <div className="tiles">
            {players.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`tile${pid === p.id ? ' on' : ''}`}
                onClick={() => setPid(p.id)}
              >
                {p.displayName}
              </button>
            ))}
          </div>
        </>
      )}
      <label className="rule-row">
        <span>{t('table.amount')}</span>
        <input
          className="num"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </label>
      <button
        className="btn primary"
        type="button"
        disabled={!pid || minor <= 0}
        onClick={() => pid && onSave(pid, minor)}
      >
        {t('table.saveRebuy')}
      </button>
    </Sheet>
  );
}

function CashOutSheet({
  rules,
  state,
  players,
  cur,
  onSave,
  onCancel,
}: {
  rules: PokerRules;
  state: PokerState;
  players: GamePlayer[];
  cur: Currency;
  onSave: (amounts: Record<string, number>) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const conv = chipConv(rules, cur);
  const [vals, setVals] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      players.map((p) => [
        p.id,
        state.cashOut[p.id] == null ? '' : conv.toInput(state.cashOut[p.id]!),
      ]),
    ),
  );
  const inPlay = players.reduce((a, p) => a + state.boughtIn[p.id], 0);
  const counted = Object.values(vals).reduce((a, v) => a + (v === '' ? 0 : conv.fromInput(v)), 0);
  const allFilled = Object.values(vals).every((v) => v !== '');
  const changed = Object.fromEntries(
    Object.entries(vals)
      .filter(([pid, v]) => v !== '' && conv.fromInput(v) !== state.cashOut[pid])
      .map(([pid, v]) => [pid, conv.fromInput(v)]),
  );
  return (
    <Sheet title={t('table.finalCashOut')} onCancel={onCancel}>
      <p className="fine">{t('table.cashOutHelp')}</p>
      <div className="card rules">
        {players.map((p) => (
          <label key={p.id} className="rule-row">
            <span>
              {p.displayName}
              <span className="muted small">
                {' '}
                · {t('table.in', { amount: formatAmount(state.boughtIn[p.id], cur) })}
              </span>
            </span>
            <input
              className="num"
              inputMode="decimal"
              aria-label={t('table.chipsFor', { name: p.displayName })}
              value={vals[p.id]}
              onChange={(e) => setVals((v) => ({ ...v, [p.id]: e.target.value }))}
            />
          </label>
        ))}
      </div>
      <p className={`small ${allFilled && counted !== inPlay ? 'error' : 'muted'}`} role="status">
        {t('table.bankCheck', {
          counted: formatAmount(counted, cur),
          inPlay: formatAmount(inPlay, cur),
        })}
        {allFilled && counted !== inPlay && ` ${t('table.bankOff')}`}
      </p>
      <button
        className="btn primary"
        type="button"
        disabled={Object.keys(changed).length === 0}
        onClick={() => onSave(changed)}
      >
        {t('table.saveCashOut')}
      </button>
    </Sheet>
  );
}

/* ---------- Blackjack ---------- */

function BlackjackSheet({
  rules,
  players,
  n,
  cur,
  onSave,
  onCancel,
}: {
  rules: BlackjackRules;
  players: GamePlayer[];
  n: number;
  cur: Currency;
  onSave: (results: Record<string, { outcome: BjOutcome; bet: number }>) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const punters = players.filter((p) => p.id !== rules.bankPlayerId);
  const [outcome, setOutcome] = useState<Record<string, BjOutcome>>({});
  const [bet, setBet] = useState<Record<string, string>>(() =>
    Object.fromEntries(punters.map((p) => [p.id, String(toMajor(rules.bet, cur))])),
  );
  const options = BJ_OUTCOMES.filter((o) => o !== 'surrender' || rules.allowSurrender);
  const valid =
    punters.every((p) => outcome[p.id]) &&
    punters.some((p) => outcome[p.id] !== 'out') &&
    punters.every((p) => outcome[p.id] === 'out' || toMinor(bet[p.id] || 0, cur) > 0);
  return (
    <Sheet title={t('table.handTitle', { n })} onCancel={onCancel}>
      <p className="fine">{t('table.bjHelp')}</p>
      {punters.map((p) => {
        const o = outcome[p.id];
        const b = toMinor(bet[p.id] || 0, cur);
        return (
          <div key={p.id} className="card stack tight">
            <div className="row">
              <strong>{p.displayName}</strong>
              <label className="small muted">
                {t('table.bet')}{' '}
                <input
                  className="num"
                  inputMode="decimal"
                  value={bet[p.id]}
                  onChange={(e) => setBet((x) => ({ ...x, [p.id]: e.target.value }))}
                />
              </label>
            </div>
            <div className="chips wrap" role="radiogroup" aria-label={p.displayName}>
              {options.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  role="radio"
                  aria-checked={o === opt}
                  className={`chip small${o === opt ? ' on' : ''}`}
                  onClick={() => setOutcome((x) => ({ ...x, [p.id]: opt }))}
                >
                  {t(`bj.${opt}`)}
                </button>
              ))}
            </div>
            {o && o !== 'out' && (
              <p className="small muted">{signed(bjAmount(rules, b, o), cur)}</p>
            )}
          </div>
        );
      })}
      <button
        className="btn primary"
        type="button"
        disabled={!valid}
        onClick={() =>
          onSave(
            Object.fromEntries(
              punters.map((p) => [
                p.id,
                { outcome: outcome[p.id], bet: toMinor(bet[p.id] || 0, cur) },
              ]),
            ),
          )
        }
      >
        {t('table.saveHand')}
      </button>
    </Sheet>
  );
}

/* ---------- Spades ---------- */

function SpadesTeams({ state, names }: { state: SpadesState; names: Record<string, string> }) {
  const { t } = useTranslation();
  return (
    <div className="teams">
      {(['A', 'B'] as const).map((team) => (
        <div key={team} className={`card team${state.winningTeam === team ? ' winner' : ''}`}>
          <div className="row">
            <span className="section-title">{t('table.team', { team })}</span>
            <span className="total">{state.score[team]}</span>
          </div>
          <p className="small">{state.teams[team].map((id) => names[id]).join(' & ')}</p>
          <p className="small muted">{t('table.bags', { count: state.bags[team] })}</p>
        </div>
      ))}
    </div>
  );
}

function SpadesSheet({
  players,
  ids,
  n,
  onSave,
  onCancel,
}: {
  players: GamePlayer[];
  ids: string[];
  n: number;
  onSave: (bids: Record<string, number>, tricks: Record<string, number>) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [step, setStep] = useState<'bids' | 'tricks'>('bids');
  const [bids, setBids] = useState<Record<string, number>>({});
  const [tricks, setTricks] = useState<Record<string, number>>({});
  const teams = teamsOf(ids);
  const cur = step === 'bids' ? bids : tricks;
  const set = step === 'bids' ? setBids : setTricks;
  const total = ids.reduce((a, id) => a + (cur[id] ?? 0), 0);
  const allSet = ids.every((id) => cur[id] !== undefined);
  const ok = step === 'bids' ? allSet : allSet && total === 13;
  return (
    <Sheet title={t('table.handTitle', { n })} onCancel={onCancel}>
      <h3 className="step-title">
        {step === 'bids' ? t('table.stepBids') : t('table.stepTricks')}
      </h3>
      {players.map((p) => (
        <div key={p.id} className="stack tight">
          <span className="small">
            <strong>{p.displayName}</strong>{' '}
            <span className="muted">
              · {t('table.team', { team: teams.A.includes(p.id) ? 'A' : 'B' })}
              {step === 'tricks' &&
                ` · ${t('table.bid')} ${bids[p.id] === 0 ? t('table.nil') : bids[p.id]}`}
            </span>
          </span>
          <div className="chips wrap num-chips" role="radiogroup" aria-label={p.displayName}>
            {Array.from({ length: 14 }, (_, i) => i).map((i) => (
              <button
                key={i}
                type="button"
                role="radio"
                aria-checked={cur[p.id] === i}
                className={`chip small${cur[p.id] === i ? ' on' : ''}`}
                onClick={() => set((x) => ({ ...x, [p.id]: i }))}
              >
                {i === 0 && step === 'bids' ? t('table.nil') : i}
              </button>
            ))}
          </div>
        </div>
      ))}
      {step === 'tricks' && (
        <p className={`small ${allSet && total !== 13 ? 'error' : 'muted'}`} role="status">
          {t('table.tricksTotal', { n: total })}
        </p>
      )}
      {step === 'bids' ? (
        <button
          className="btn primary"
          type="button"
          disabled={!ok}
          onClick={() => setStep('tricks')}
        >
          {t('table.next')}
        </button>
      ) : (
        <div className="row">
          <button className="btn link" type="button" onClick={() => setStep('bids')}>
            ← {t('common.back')}
          </button>
          <button
            className="btn primary"
            type="button"
            disabled={!ok}
            onClick={() => onSave(bids, tricks)}
          >
            {t('table.saveHand')}
          </button>
        </div>
      )}
    </Sheet>
  );
}

/* ---------- shared ---------- */

function History({
  title,
  players,
  rows,
}: {
  title: string;
  players: GamePlayer[];
  rows: { key: string; n: number; cells: Record<string, string> }[];
}) {
  return (
    <section className="stack">
      <h3 className="section-title">{title}</h3>
      <div className="table-wrap">
        <table className="rounds">
          <thead>
            <tr>
              <th scope="col">#</th>
              {players.map((p) => (
                <th key={p.id} scope="col">
                  {p.displayName}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <th scope="row">{r.n}</th>
                {players.map((p) => (
                  <td key={p.id}>{r.cells[p.id] ?? '—'}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/* ---------- 21-card Rummy ---------- */

type R21Payload = {
  winnerId: string;
  points: Record<string, number>;
  dropped: string[];
  bonus: Record<string, number>;
};

/** Three steps: who won → everyone else's points (drop / middle / full / number) → value cards & marriages. */
function Rummy21Sheet({
  rules,
  players,
  n,
  onSave,
  onCancel,
}: {
  rules: Rummy21Rules;
  players: GamePlayer[];
  n: number;
  onSave: (p: R21Payload) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [winner, setWinner] = useState<string | null>(null);
  const [pts, setPts] = useState<Record<string, string>>({});
  const [kind, setKind] = useState<Record<string, 'drop' | 'middleDrop' | null>>({});
  const [bonus, setBonus] = useState<Record<string, string>>({});
  const others = players.filter((p) => p.id !== winner);
  const dropped = others.filter((p) => kind[p.id]).map((p) => p.id);
  const inRound = players.filter((p) => !dropped.includes(p.id));
  const ptsOk = others.every((p) => {
    const v = pts[p.id];
    return (
      v !== undefined &&
      v !== '' &&
      Number.isInteger(Number(v)) &&
      Number(v) >= 0 &&
      Number(v) <= rules.fullCount
    );
  });
  const bonusOk = Object.values(bonus).every(
    (v) => v === '' || (Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 5000),
  );
  const setPreset = (pid: string, k: 'drop' | 'middleDrop' | 'fullCount') => {
    setPts((x) => ({ ...x, [pid]: String(rules[k]) }));
    setKind((x) => ({ ...x, [pid]: k === 'fullCount' ? null : k }));
  };

  function save() {
    if (!winner) return;
    onSave({
      winnerId: winner,
      points: Object.fromEntries(others.map((p) => [p.id, Number(pts[p.id])])),
      dropped,
      bonus: Object.fromEntries(
        inRound
          .filter((p) => bonus[p.id] && Number(bonus[p.id]) > 0)
          .map((p) => [p.id, Number(bonus[p.id])]),
      ),
    });
  }

  return (
    <Sheet title={t('round.title', { n })} onCancel={onCancel}>
      <p className="fine">{t('table.r21Step', { step, total: 3 })}</p>
      {step === 1 && (
        <>
          <h3 className="step-title">{t('round.step1')}</h3>
          <div className="tiles">
            {players.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`tile${winner === p.id ? ' on' : ''}`}
                aria-pressed={winner === p.id}
                onClick={() => setWinner(p.id)}
              >
                {p.displayName}
              </button>
            ))}
          </div>
          <button
            className="btn primary"
            type="button"
            disabled={!winner}
            onClick={() => setStep(2)}
          >
            {t('table.nextStep')}
          </button>
        </>
      )}
      {step === 2 && (
        <>
          <h3 className="step-title">{t('table.r21Points')}</h3>
          {others.map((p) => (
            <div key={p.id} className="card stack tight">
              <div className="row">
                <strong>{p.displayName}</strong>
                <input
                  className="num"
                  inputMode="numeric"
                  aria-label={t('table.pointsFor', { name: p.displayName })}
                  value={pts[p.id] ?? ''}
                  onChange={(e) => {
                    setPts((x) => ({ ...x, [p.id]: e.target.value }));
                    setKind((x) => ({ ...x, [p.id]: null }));
                  }}
                />
              </div>
              <div className="chips wrap">
                {(['drop', 'middleDrop', 'fullCount'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    className={`chip small${
                      (
                        k === 'fullCount'
                          ? !kind[p.id] && pts[p.id] === String(rules.fullCount)
                          : kind[p.id] === k
                      )
                        ? ' on'
                        : ''
                    }`}
                    onClick={() => setPreset(p.id, k)}
                  >
                    {t(`round.${k}`)} {rules[k]}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <div className="row">
            <button className="btn link" type="button" onClick={() => setStep(1)}>
              ← {t('common.back')}
            </button>
            <button
              className="btn primary"
              type="button"
              disabled={!ptsOk}
              onClick={() => setStep(3)}
            >
              {t('table.nextStep')}
            </button>
          </div>
        </>
      )}
      {step === 3 && (
        <>
          <h3 className="step-title">{t('table.r21Bonus')}</h3>
          <p className="fine">{t('table.r21BonusHelp')}</p>
          {inRound.map((p) => (
            <div key={p.id} className="card stack tight">
              <div className="row">
                <strong>{p.displayName}</strong>
                <input
                  className="num"
                  inputMode="numeric"
                  placeholder="0"
                  aria-label={t('table.bonusFor', { name: p.displayName })}
                  value={bonus[p.id] ?? ''}
                  onChange={(e) => setBonus((x) => ({ ...x, [p.id]: e.target.value }))}
                />
              </div>
              <div className="chips wrap">
                {RUMMY21_BONUS_PRESETS.map((v) => (
                  <button
                    key={v}
                    type="button"
                    className={`chip small${bonus[p.id] === String(v) ? ' on' : ''}`}
                    onClick={() =>
                      setBonus((x) => ({ ...x, [p.id]: x[p.id] === String(v) ? '' : String(v) }))
                    }
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>
          ))}
          {dropped.length > 0 && (
            <p className="small muted">
              {t('table.r21DroppedNoBonus', {
                names: players
                  .filter((p) => dropped.includes(p.id))
                  .map((p) => p.displayName)
                  .join(', '),
              })}
            </p>
          )}
          <div className="row">
            <button className="btn link" type="button" onClick={() => setStep(2)}>
              ← {t('common.back')}
            </button>
            <button className="btn primary" type="button" disabled={!bonusOk} onClick={save}>
              {t('round.save')}
            </button>
          </div>
        </>
      )}
    </Sheet>
  );
}

/* ---------- Bridge (Chicago) ---------- */

const SUIT: Record<Strain, string> = { C: '♣', D: '♦', H: '♥', S: '♠', NT: 'NT' };
const RED_STRAIN = new Set<Strain>(['D', 'H']);

function StrainMark({ s }: { s: Strain }) {
  return <span className={RED_STRAIN.has(s) ? 'suit-red' : undefined}>{SUIT[s]}</span>;
}

function vulText(t: ReturnType<typeof useTranslation>['t'], v: { A: boolean; B: boolean }) {
  return v.A && v.B
    ? t('table.vulBoth')
    : v.A
      ? t('table.vulNS')
      : v.B
        ? t('table.vulEW')
        : t('table.vulNone');
}

function BridgeNext({ state, names }: { state: BridgeState; names: Record<string, string> }) {
  const { t } = useTranslation();
  const n = state.next;
  const inRound = ((n.number - 1) % 4) + 1;
  return (
    <div className="stack tight">
      <span className="section-title">
        {t('table.dealOfRound', { n: inRound })} · {t('table.dealer', { name: names[n.dealer] })}
      </span>
      <span className="small">{vulText(t, n.vulnerable)}</span>
    </div>
  );
}

function BridgeTeams({ state, names }: { state: BridgeState; names: Record<string, string> }) {
  const { t } = useTranslation();
  return (
    <div className="teams">
      {(['A', 'B'] as const).map((team) => (
        <div key={team} className={`card team${state.winningTeam === team ? ' winner' : ''}`}>
          <div className="row">
            <span className="section-title">{team === 'A' ? t('table.ns') : t('table.ew')}</span>
            <span className="total">{state.score[team]}</span>
          </div>
          <p className="small">{state.teams[team].map((id) => names[id]).join(' & ')}</p>
        </div>
      ))}
    </div>
  );
}

function BridgeHistory({ state, names }: { state: BridgeState; names: Record<string, string> }) {
  const { t } = useTranslation();
  return (
    <section className="stack">
      <h3 className="section-title">{t('table.deals')}</h3>
      <div className="table-wrap">
        <table className="rounds">
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">{t('table.contract')}</th>
              <th scope="col">{t('table.result')}</th>
              <th scope="col">{t('table.ns')}</th>
              <th scope="col">{t('table.ew')}</th>
            </tr>
          </thead>
          <tbody>
            {[...state.hands].reverse().map((h) => (
              <tr key={h.eventId}>
                <th scope="row">{h.number}</th>
                <td>
                  {h.passed || !h.contract ? (
                    t('table.passedOut')
                  ) : (
                    <>
                      {h.contract.level}
                      <StrainMark s={h.contract.strain} />
                      {h.contract.doubled === 2 ? 'XX' : h.contract.doubled === 1 ? 'X' : ''}{' '}
                      <span className="muted">{names[h.declarer!]}</span>
                    </>
                  )}
                </td>
                <td>
                  {h.result === null
                    ? '—'
                    : h.result === 0
                      ? '='
                      : h.result > 0
                        ? `+${h.result}`
                        : h.result}
                </td>
                <td>{h.score.A || ''}</td>
                <td>{h.score.B || ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

type BridgePayload =
  | { passed: true }
  | { declarer: string; level: number; strain: Strain; doubled: 0 | 1 | 2; tricks: number };

/** Declarer → contract (level, strain, double) → tricks taken; live preview of the score. */
function BridgeSheet({
  state,
  players,
  onSave,
  onCancel,
}: {
  state: BridgeState;
  players: GamePlayer[];
  onSave: (p: BridgePayload) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [declarer, setDeclarer] = useState<string | null>(null);
  const [level, setLevel] = useState<number | null>(null);
  const [strain, setStrain] = useState<Strain | null>(null);
  const [doubled, setDoubled] = useState<0 | 1 | 2>(0);
  const [tricks, setTricks] = useState<number | null>(null);
  const n = state.next;
  const dTeam = declarer ? (state.teams.A.includes(declarer) ? 'A' : 'B') : null;
  const vul = dTeam ? n.vulnerable[dTeam] : false;
  const ready = declarer && level && strain && tricks !== null;
  const pts = ready ? bridgeScore({ level: level!, strain: strain!, doubled }, tricks!, vul) : null;
  const need = level ? level + 6 : null;
  const teamName = (team: 'A' | 'B') => (team === 'A' ? t('table.ns') : t('table.ew'));

  return (
    <Sheet title={t('table.dealTitle', { n: n.number })} onCancel={onCancel}>
      <p className="small muted">
        {t('table.dealer', { name: players.find((p) => p.id === n.dealer)?.displayName })} ·{' '}
        {vulText(t, n.vulnerable)}
      </p>
      <h3 className="step-title">{t('table.whoDeclared')}</h3>
      <div className="tiles">
        {players.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`tile${declarer === p.id ? ' on' : ''}`}
            aria-pressed={declarer === p.id}
            onClick={() => setDeclarer(p.id)}
          >
            {p.displayName}
            <span className="fine">
              {state.teams.A.includes(p.id) ? t('table.ns') : t('table.ew')}
            </span>
          </button>
        ))}
      </div>
      <h3 className="step-title">{t('table.contract')}</h3>
      <div className="chips wrap num-chips" role="radiogroup" aria-label={t('table.level')}>
        {[1, 2, 3, 4, 5, 6, 7].map((l) => (
          <button
            key={l}
            type="button"
            role="radio"
            aria-checked={level === l}
            className={`chip small${level === l ? ' on' : ''}`}
            onClick={() => setLevel(l)}
          >
            {l}
          </button>
        ))}
      </div>
      <div className="chips wrap" role="radiogroup" aria-label={t('table.trump')}>
        {STRAINS.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={strain === s}
            aria-label={t(`table.strain_${s}`)}
            className={`chip strain${strain === s ? ' on' : ''}`}
            onClick={() => setStrain(s)}
          >
            <StrainMark s={s} />
          </button>
        ))}
      </div>
      <div className="chips" role="radiogroup" aria-label={t('table.doubling')}>
        {([0, 1, 2] as const).map((d) => (
          <button
            key={d}
            type="button"
            role="radio"
            aria-checked={doubled === d}
            className={`chip small${doubled === d ? ' on' : ''}`}
            onClick={() => setDoubled(d)}
          >
            {t(`table.dbl_${d}`)}
          </button>
        ))}
      </div>
      {need && (
        <>
          <h3 className="step-title">
            {t('table.tricksTaken', { team: dTeam ? teamName(dTeam) : '' })}{' '}
            <span className="muted small">· {t('table.needed', { n: need })}</span>
          </h3>
          <div
            className="chips wrap num-chips"
            role="radiogroup"
            aria-label={t('table.tricksTaken', { team: '' })}
          >
            {Array.from({ length: 14 }, (_, i) => i).map((i) => (
              <button
                key={i}
                type="button"
                role="radio"
                aria-checked={tricks === i}
                className={`chip small${tricks === i ? ' on' : ''}`}
                onClick={() => setTricks(i)}
              >
                {i}
              </button>
            ))}
          </div>
        </>
      )}
      {pts !== null && dTeam && (
        <p className="card bridge-preview" role="status">
          <strong>
            {level}
            <StrainMark s={strain!} />
            {doubled === 2 ? 'XX' : doubled === 1 ? 'X' : ''}
          </strong>{' '}
          {tricks! - need! === 0
            ? t('table.made')
            : tricks! > need!
              ? t('table.madeOver', { n: tricks! - need! })
              : t('table.down', { n: need! - tricks! })}{' '}
          →{' '}
          <strong>
            {pts >= 0 ? teamName(dTeam) : teamName(dTeam === 'A' ? 'B' : 'A')} +{Math.abs(pts)}
          </strong>
          {vul && <span className="muted small"> · {t('table.vulnerable')}</span>}
        </p>
      )}
      <div className="row">
        <button className="btn link" type="button" onClick={() => onSave({ passed: true })}>
          {t('table.passedOutSave')}
        </button>
        <button
          className="btn primary"
          type="button"
          disabled={!ready}
          onClick={() =>
            ready &&
            onSave({
              declarer: declarer!,
              level: level!,
              strain: strain!,
              doubled,
              tricks: tricks!,
            })
          }
        >
          {t('table.saveDeal')}
        </button>
      </div>
    </Sheet>
  );
}
