import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  computeRummy,
  dropsLeft,
  pointsToGo,
  settleUp,
  type GameDetail,
} from '@shuffletally/shared';
import { api, ApiError, type Me } from '../lib/api';
import {
  asGameEvents,
  dropPending,
  enqueue,
  flush,
  pending,
  type PendingEvent,
} from '../lib/outbox';
import { formatAmount, signed } from '../lib/money';
import { clock, duration, playedMs, timeOfDay } from '../lib/time';
import { TopBar } from '../components/TopBar';
import { Footer } from '../components/Footer';
import { RulesLink } from '../components/RulesLink';
import { RoundEntry } from '../components/RoundEntry';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { loadDraft, saveDraft, type Draft, type DropKind } from '../lib/draft';
import { useLive } from '../lib/useLive';
import { useGroupTheme } from '../lib/useGroupTheme';
import { TableBoard } from './TableBoard';

/** Fallback polling; live updates normally arrive over the WebSocket. */
const POLL_MS = 15000;

export function Scoreboard({ me, onSignOut }: { me: Me; onSignOut: () => void }) {
  const { t } = useTranslation();
  const { gameId } = useParams() as { gameId: string };
  const [detail, setDetail] = useState<GameDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [queued, setQueued] = useState<PendingEvent[]>(() => pending(gameId));
  const [offline, setOffline] = useState(false);
  const [rejected, setRejected] = useState<string | null>(null);
  const [entering, setEntering] = useState(false);
  const [confirm, setConfirm] = useState<'undo' | 'end' | null>(null);
  const [dropFor, setDropFor] = useState<string | null>(null);
  const [draftTick, setDraftTick] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const [copied, setCopied] = useState(false);
  /** Ticks shown immediately while the server saves them. */
  const [ticks, setTicks] = useState<Record<string, boolean>>({});

  const refresh = useCallback(async () => {
    const res = await flush(gameId);
    setOffline(res.offline);
    if (res.rejected.length) setRejected(res.rejected[0].error);
    setQueued(pending(gameId));
    try {
      setDetail(await api<GameDetail>(`/games/${gameId}`));
      setLoadError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setLoadError('not_found');
      else setOffline(true);
    }
  }, [gameId]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), POLL_MS);
    const online = () => void refresh();
    window.addEventListener('online', online);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', online);
    };
  }, [refresh]);

  const { viewers } = useLive(gameId, () => void refresh());
  useGroupTheme(detail?.game.theme);
  const isRummy =
    !detail || detail.game.gameType === 'rummy13' || detail.game.gameType === 'rummy7';

  function add(type: string, payload: Record<string, unknown>) {
    enqueue(gameId, type as PendingEvent['type'], payload);
    setQueued(pending(gameId));
    void refresh();
  }
  function undoEvent(eventId: string) {
    if (queued.some((q) => q.clientId === eventId)) {
      dropPending(gameId, eventId);
      setQueued(pending(gameId));
    } else add('void', { eventId });
  }

  const ids = useMemo(() => detail?.players.map((p) => p.id) ?? [], [detail]);
  const names = useMemo(
    () => Object.fromEntries(detail?.players.map((p) => [p.id, p.displayName]) ?? []),
    [detail],
  );
  const state = useMemo(
    () =>
      detail && isRummy
        ? computeRummy(detail.game.rules, ids, [...detail.events, ...asGameEvents(queued)])
        : null,
    [detail, ids, queued, isRummy],
  );

  if (loadError)
    return (
      <main className="page">
        <TopBar me={me} onSignOut={onSignOut} back="/" />
        <p className="error">{t(`errors.${loadError}`)}</p>
      </main>
    );
  if (detail && !isRummy)
    return (
      <TableBoard
        me={me}
        onSignOut={onSignOut}
        detail={detail as never}
        queued={queued}
        offline={offline}
        rejected={rejected}
        now={now}
        viewers={viewers}
        add={add}
        undo={undoEvent}
        refresh={refresh}
      />
    );
  if (!detail || !state) return <main className="page center muted">{t('common.loading')}</main>;

  const { game, players } = detail;
  const rules = game.rules;
  const cur = game.currency;
  const pool = rules.variant === 'pool';
  const finished = state.finished;
  const inRound = pool ? players.filter((p) => state.active.includes(p.id)) : players;
  const lastRound = state.rounds[state.rounds.length - 1];
  const endPreview = finished
    ? []
    : settleUp(
        computeRummy(rules, ids, [
          ...detail.events,
          ...asGameEvents(queued),
          { id: 'preview-end', type: 'end', payload: {} },
        ]).nets,
      );
  const inRoundOf = (r: typeof lastRound) =>
    Object.keys(r.points).filter((pid) => pid !== r.winnerId);
  // Paused if the server says so, adjusted by pause/resume taps not yet synced.
  const paused = queued.reduce(
    (p, q) => (q.type === 'pause' ? true : q.type === 'resume' ? false : p),
    game.status === 'paused',
  );
  const roundNo = state.rounds.length + 1;
  const played = playedMs(
    game.startedAt,
    [...detail.events, ...asGameEvents(queued)],
    game.endedAt,
    now,
  );
  void draftTick; // re-read the draft after changes
  const draft: Draft = finished ? {} : loadDraft(gameId, roundNo);
  const setDrop = (pid: string, kind: DropKind | null) => {
    const next = { ...draft };
    if (kind) next[pid] = kind;
    else delete next[pid];
    saveDraft(gameId, roundNo, next);
    setDraftTick((n) => n + 1);
    setDropFor(null);
  };
  const lines = finished
    ? detail.settlements.length || game.status === 'finished'
      ? detail.settlements.map((l) => ({ ...l, from: l.fromPlayerId, to: l.toPlayerId }))
      : settleUp(state.nets).map((l, i) => ({
          ...l,
          id: `preview-${i}`,
          settled: false,
          fromPlayerId: l.from,
          toPlayerId: l.to,
        }))
    : [];

  function undoLast() {
    if (lastRound) undoEvent(lastRound.eventId);
  }

  async function toggleLine(id: string, settled: boolean) {
    if (id.startsWith('preview-')) return;
    setTicks((t) => ({ ...t, [id]: settled }));
    try {
      await api(`/games/${gameId}/settlements/${id}`, { settled });
      await refresh();
    } finally {
      setTicks((t) => {
        const next = { ...t };
        delete next[id];
        return next;
      });
    }
  }

  async function share() {
    const head = `🃏 ${game.groupName} · ${t(`games.${game.gameType}`)} (${t(`variant.${rules.variant}`)})`;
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

  const ordered = finished
    ? [...players].sort((a, b) => state.nets[b.id] - state.nets[a.id])
    : players;

  return (
    <main className="page">
      <TopBar me={me} onSignOut={onSignOut} back={`/groups/${game.groupId}`} />

      <header className="stack tight">
        <div className="row">
          <h2 className="heading">
            {t(`games.${game.gameType}`)} · {t(`variant.${rules.variant}`)}
            {pool ? ` ${rules.poolLimit}` : ''}
          </h2>
          <RulesLink className="rules-link" game={game.gameType}>
            ⓘ {t('rulebook.open')}
          </RulesLink>
        </div>
        <p className="muted">
          {game.groupName} · {game.tableLabel} ·{' '}
          {finished ? t('board.finished') : t('board.round', { n: state.rounds.length + 1 })}
          {pool && ` · ${t('board.pot', { pot: formatAmount(state.pot, cur) })}`}
          {rules.variant === 'deals' &&
            ` · ${t('board.dealsOf', { n: Math.min(state.rounds.length, rules.deals), total: rules.deals })}`}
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
            <>
              <div className="card in-round">
                <div className="row">
                  <span className="section-title">{t('board.inProgress', { n: roundNo })}</span>
                  <span className="fine">{t('board.dropsHint')}</span>
                </div>
                <div className="chips wrap">
                  {inRound.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={`chip small${draft[p.id] ? ` dropped ${draft[p.id] === 'drop' ? 'kind-drop' : 'kind-mid'}` : ''}`}
                      aria-expanded={dropFor === p.id}
                      onClick={() => setDropFor(dropFor === p.id ? null : p.id)}
                    >
                      {p.displayName}
                      {draft[p.id] && ` · ${t(`round.${draft[p.id]}`)} ${rules[draft[p.id]]}`}
                    </button>
                  ))}
                </div>
                {dropFor && (
                  <div className="presets">
                    <span className="small muted">{names[dropFor]}:</span>
                    <button
                      type="button"
                      className="chip small"
                      onClick={() => setDrop(dropFor, 'drop')}
                    >
                      {t('round.drop')} {rules.drop}
                    </button>
                    <button
                      type="button"
                      className="chip small"
                      onClick={() => setDrop(dropFor, 'middleDrop')}
                    >
                      {t('round.middleDrop')} {rules.middleDrop}
                    </button>
                    {draft[dropFor] && (
                      <button
                        type="button"
                        className="chip small"
                        onClick={() => setDrop(dropFor, null)}
                      >
                        {t('board.clearDrop')}
                      </button>
                    )}
                  </div>
                )}
                <button className="btn outline" type="button" onClick={() => setEntering(true)}>
                  <svg className="plus-circle" viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="12" cy="12" r="12" />
                    <path d="M12 7v10M7 12h10" />
                  </svg>
                  {t('board.addScores', { n: roundNo })}
                </button>
              </div>
            </>
          )}
          <div className="row">
            <button
              className="btn link"
              type="button"
              disabled={!lastRound || paused}
              onClick={() => setConfirm('undo')}
            >
              ↶ {t('board.undo')}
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
          <span className="muted">
            {' · '}
            {t('board.afterRounds', { count: state.rounds.length })}
          </span>
        </h3>
        {ordered.map((p) => {
          const total = state.totals[p.id];
          const isOut = state.out.includes(p.id);
          const pct = pool ? Math.min(100, (total / rules.poolLimit) * 100) : 0;
          return (
            <div
              key={p.id}
              className={`card player-card${isOut ? ' out' : ''}${state.winnerId === p.id ? ' winner' : ''}`}
            >
              <div className="row">
                <span>
                  <strong>{p.displayName}</strong>
                  {p.id === detail.myPlayerId && (
                    <span className="muted small"> · {t('groups.you')}</span>
                  )}
                  {state.winnerId === p.id && <span className="badge"> {t('board.winner')}</span>}
                  {isOut && <span className="badge out"> {t('board.out')}</span>}
                </span>
                <span className="total" aria-label={t('board.totalFor', { name: p.displayName })}>
                  {total}
                </span>
              </div>
              {pool && (
                <>
                  <div className="bar" aria-hidden="true">
                    <div style={{ width: `${pct}%` }} className={pct > 80 ? 'hot' : ''} />
                  </div>
                  <div className="row small muted">
                    <span>
                      {isOut
                        ? t('board.outAt', { limit: rules.poolLimit })
                        : t('board.toGo', {
                            n: pointsToGo(rules, total),
                            drops: dropsLeft(rules, total),
                          })}
                      {state.entries[p.id] > 1 &&
                        ` · ${t('board.rejoined', { count: state.entries[p.id] - 1 })}`}
                    </span>
                    {isOut && state.rejoinScore !== null && !finished && (
                      <button
                        className="btn link"
                        type="button"
                        onClick={() => add('rejoin', { playerId: p.id })}
                      >
                        {t('board.rejoin', {
                          score: state.rejoinScore,
                          entry: formatAmount(rules.entry, cur),
                        })}
                      </button>
                    )}
                  </div>
                </>
              )}
              {(!pool || finished) && (
                <div
                  className={`net ${state.nets[p.id] > 0 ? 'up' : state.nets[p.id] < 0 ? 'down' : ''}`}
                >
                  {signed(state.nets[p.id], cur)}
                </div>
              )}
            </div>
          );
        })}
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

      {state.rounds.length > 0 && (
        <section className="stack">
          <h3 className="section-title">{t('board.rounds')}</h3>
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
                {[...state.rounds].reverse().map((r) => (
                  <tr key={r.eventId}>
                    <th scope="row">{r.number}</th>
                    {players.map((p) => (
                      <td key={p.id} className={r.winnerId === p.id ? 'won' : ''}>
                        {r.winnerId === p.id ? '★ 0' : (r.points[p.id] ?? '—')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {confirm === 'undo' && lastRound && (
        <ConfirmDialog
          title={t('confirm.undoTitle', { n: lastRound.number })}
          confirmLabel={t('confirm.undoButton', { n: lastRound.number })}
          danger
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            setConfirm(null);
            undoLast();
          }}
        >
          <p>{t('confirm.undoWhat')}</p>
          <ul className="confirm-list">
            <li>
              ★ {names[lastRound.winnerId]} — {t('confirm.declared')}
            </li>
            {inRoundOf(lastRound).map((pid) => (
              <li key={pid}>
                {t('confirm.undoLine', {
                  name: names[pid],
                  points: lastRound.points[pid],
                  from: state.totals[pid],
                  to: state.totals[pid] - (lastRound.points[pid] ?? 0),
                })}
              </li>
            ))}
          </ul>
          <p className="fine">{t('confirm.undoNote')}</p>
        </ConfirmDialog>
      )}

      {confirm === 'end' && (
        <ConfirmDialog
          title={t('confirm.endTitle')}
          confirmLabel={t('confirm.endButton')}
          danger
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            setConfirm(null);
            add('end', {});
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
          <p>{t(pool ? 'board.endHelpPool' : 'board.endHelp')}</p>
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
        </ConfirmDialog>
      )}

      {entering && (
        <RoundEntry
          rules={rules}
          roundNumber={roundNo}
          players={inRound}
          draft={draft}
          onCancel={() => setEntering(false)}
          onSave={(winnerId, points) => {
            setEntering(false);
            saveDraft(gameId, roundNo, {});
            add('round', { winnerId, points });
          }}
        />
      )}
      <Footer game={game.gameType} />
    </main>
  );
}
