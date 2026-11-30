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
  type PokerRules,
  type PokerState,
  type SpadesRules,
  type SpadesState,
} from '@shuffletally/shared';
import { api, type Me } from '../lib/api';
import { asGameEvents, type PendingEvent } from '../lib/outbox';
import { formatAmount, signed, toMajor, toMinor } from '../lib/money';
import { clock, duration, playedMs, timeOfDay } from '../lib/time';
import { TopBar } from '../components/TopBar';
import { Footer } from '../components/Footer';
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
  const [sheet, setSheet] = useState<'rebuy' | 'cashout' | 'hand' | null>(null);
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
  const ordered = finished ? [...players].sort((a, b) => nets[b.id] - nets[a.id]) : players;

  return (
    <main className="page">
      <TopBar me={me} onSignOut={onSignOut} back={`/groups/${game.groupId}`} />

      <header className="stack tight">
        <h2 className="heading">{t(`games.${gameType}`)}</h2>
        <p className="muted">
          {game.groupName} · {game.tableLabel} ·{' '}
          {finished ? t('board.finished') : t(`table.subtitle.${gameType}`, { n: count + 1 })}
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
                <PokerActions
                  rules={game.rules as unknown as PokerRules}
                  state={state as PokerState}
                  cur={cur}
                  onRebuy={() => setSheet('rebuy')}
                  onCashOut={() => setSheet('cashout')}
                />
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
          <span className="muted"> · {t('table.after', { unit })}</span>
        </h3>
        {gameType === 'spades' && <SpadesTeams state={state as SpadesState} names={names} />}
        {ordered.map((p) => (
          <div key={p.id} className={`card player-card${state.winnerId === p.id ? ' winner' : ''}`}>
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
              </span>
              <span className={`total net ${nets[p.id] > 0 ? 'up' : nets[p.id] < 0 ? 'down' : ''}`}>
                {gameType === 'poker' && !finished
                  ? formatAmount((state as PokerState).boughtIn[p.id], cur)
                  : signed(nets[p.id], cur)}
              </span>
            </div>
            {gameType === 'poker' && <PokerLine state={state as PokerState} pid={p.id} cur={cur} />}
          </div>
        ))}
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
          confirmLabel={endBlock ? t('table.cashOutFirst') : t('confirm.endButton')}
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
          rules={game.rules as unknown as PokerRules}
          players={players}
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
          state={state as PokerState}
          players={players}
          cur={cur}
          onCancel={() => setSheet(null)}
          onSave={(amounts) => {
            setSheet(null);
            for (const [pid, amount] of Object.entries(amounts))
              add('cashout', { playerId: pid, amount });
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
      <Footer />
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

function PokerActions({
  rules,
  state,
  cur,
  onRebuy,
  onCashOut,
}: {
  rules: PokerRules;
  state: PokerState;
  cur: Currency;
  onRebuy: () => void;
  onCashOut: () => void;
}) {
  const { t } = useTranslation();
  const inPlay = Object.values(state.boughtIn).reduce((a, b) => a + b, 0);
  return (
    <>
      <div className="row">
        <span className="section-title">
          {t('table.inPlay', { amount: formatAmount(inPlay, cur) })}
        </span>
        <span className="fine">
          {t('table.buyInIs', { amount: formatAmount(rules.buyIn, cur) })}
        </span>
      </div>
      {rules.allowRebuy && <AddButton label={t('table.rebuy')} onClick={onRebuy} />}
      <button className="btn secondary" type="button" onClick={onCashOut}>
        {t('table.cashOut')}
      </button>
    </>
  );
}

function PokerLine({ state, pid, cur }: { state: PokerState; pid: string; cur: Currency }) {
  const { t } = useTranslation();
  const out = state.cashOut[pid];
  return (
    <div className="row small muted">
      <span>{t('table.buyIns', { count: state.buyIns[pid] })}</span>
      <span>
        {out === null || out === undefined
          ? t('table.stillPlaying')
          : t('table.cashedOut', { amount: formatAmount(out, cur) })}
      </span>
    </div>
  );
}

function RebuySheet({
  rules,
  players,
  cur,
  onSave,
  onCancel,
}: {
  rules: PokerRules;
  players: GamePlayer[];
  cur: Currency;
  onSave: (pid: string, amount: number) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [pid, setPid] = useState<string | null>(null);
  const [amount, setAmount] = useState(String(toMajor(rules.buyIn, cur)));
  const minor = toMinor(amount || 0, cur);
  return (
    <Sheet title={t('table.rebuy')} onCancel={onCancel}>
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
  state,
  players,
  cur,
  onSave,
  onCancel,
}: {
  state: PokerState;
  players: GamePlayer[];
  cur: Currency;
  onSave: (amounts: Record<string, number>) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [vals, setVals] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      players.map((p) => [
        p.id,
        state.cashOut[p.id] == null ? '' : String(toMajor(state.cashOut[p.id]!, cur)),
      ]),
    ),
  );
  const inPlay = Object.values(state.boughtIn).reduce((a, b) => a + b, 0);
  const counted = Object.values(vals).reduce((a, v) => a + (v === '' ? 0 : toMinor(v, cur)), 0);
  const allFilled = Object.values(vals).every((v) => v !== '');
  const changed = Object.fromEntries(
    Object.entries(vals)
      .filter(([pid, v]) => v !== '' && toMinor(v, cur) !== state.cashOut[pid])
      .map(([pid, v]) => [pid, toMinor(v, cur)]),
  );
  return (
    <Sheet title={t('table.cashOut')} onCancel={onCancel}>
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
