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
import { TopBar } from '../components/TopBar';
import { Footer } from '../components/Footer';
import { RoundEntry } from '../components/RoundEntry';

const POLL_MS = 5000;

export function Scoreboard({ me, onSignOut }: { me: Me; onSignOut: () => void }) {
  const { t } = useTranslation();
  const { gameId } = useParams() as { gameId: string };
  const [detail, setDetail] = useState<GameDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [queued, setQueued] = useState<PendingEvent[]>(() => pending(gameId));
  const [offline, setOffline] = useState(false);
  const [rejected, setRejected] = useState<string | null>(null);
  const [entering, setEntering] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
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

  const ids = useMemo(() => detail?.players.map((p) => p.id) ?? [], [detail]);
  const names = useMemo(
    () => Object.fromEntries(detail?.players.map((p) => [p.id, p.displayName]) ?? []),
    [detail],
  );
  const state = useMemo(
    () =>
      detail
        ? computeRummy(detail.game.rules, ids, [...detail.events, ...asGameEvents(queued)])
        : null,
    [detail, ids, queued],
  );

  if (loadError)
    return (
      <main className="page">
        <TopBar me={me} onSignOut={onSignOut} back="/" />
        <p className="error">{t(`errors.${loadError}`)}</p>
      </main>
    );
  if (!detail || !state) return <main className="page center muted">{t('common.loading')}</main>;

  const { game, players } = detail;
  const rules = game.rules;
  const cur = game.currency;
  const pool = rules.variant === 'pool';
  const finished = state.finished;
  const inRound = pool ? players.filter((p) => state.active.includes(p.id)) : players;
  const lastRound = state.rounds[state.rounds.length - 1];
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

  function add(type: PendingEvent['type'], payload: Record<string, unknown>) {
    enqueue(gameId, type, payload);
    setQueued(pending(gameId));
    void refresh();
  }

  function undoLast() {
    if (!lastRound) return;
    if (queued.some((q) => q.clientId === lastRound.eventId)) {
      dropPending(gameId, lastRound.eventId);
      setQueued(pending(gameId));
    } else add('void', { eventId: lastRound.eventId });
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
        <h2 className="heading">
          {t(`games.${game.gameType}`)} · {t(`variant.${rules.variant}`)}
          {pool ? ` ${rules.poolLimit}` : ''}
        </h2>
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

      <section className="stack">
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

      {finished ? (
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
      ) : (
        <section className="stack">
          <button className="btn primary big" type="button" onClick={() => setEntering(true)}>
            + {t('board.addRound')}
          </button>
          <div className="row">
            <button className="btn link" type="button" disabled={!lastRound} onClick={undoLast}>
              ↶ {t('board.undo')}
            </button>
            {!confirmEnd ? (
              <button className="btn link" type="button" onClick={() => setConfirmEnd(true)}>
                {t('board.end')}
              </button>
            ) : (
              <span className="inline-actions">
                <button
                  className="btn link danger"
                  type="button"
                  onClick={() => {
                    setConfirmEnd(false);
                    add('end', {});
                  }}
                >
                  {t('board.confirmEnd')}
                </button>
                <button className="btn link" type="button" onClick={() => setConfirmEnd(false)}>
                  {t('common.cancel')}
                </button>
              </span>
            )}
          </div>
          {confirmEnd && <p className="fine">{t(pool ? 'board.endHelpPool' : 'board.endHelp')}</p>}
        </section>
      )}

      {entering && (
        <RoundEntry
          rules={rules}
          roundNumber={state.rounds.length + 1}
          players={inRound}
          onCancel={() => setEntering(false)}
          onSave={(winnerId, points) => {
            setEntering(false);
            add('round', { winnerId, points });
          }}
        />
      )}
      <Footer />
    </main>
  );
}
