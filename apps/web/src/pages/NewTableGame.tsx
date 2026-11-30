import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  ENGINES,
  teamsOf,
  type BlackjackRules,
  type GameType,
  type GroupDetail,
  type PokerRules,
  type SpadesRules,
} from '@shuffletally/shared';
import { api, ApiError, type Me } from '../lib/api';
import { useApi } from '../lib/useApi';
import { formatAmount, toMajor, toMinor } from '../lib/money';
import { TopBar } from '../components/TopBar';
import { Footer } from '../components/Footer';
import { NewGame } from './NewGame';

type TableGame = 'poker' | 'blackjack' | 'spades';
type Rules = PokerRules | BlackjackRules | SpadesRules;

/** /groups/:id/new/:game — Rummy keeps its own setup page; the other games use this one. */
export function NewGameRoute(props: { me: Me; onSignOut: () => void }) {
  const { game } = useParams() as { game: GameType };
  if (game === 'rummy13' || game === 'rummy7') return <NewGame {...props} />;
  if (game in ENGINES) return <NewTableGame {...props} game={game as TableGame} />;
  return <NewGame {...props} />;
}

function NewTableGame({ me, onSignOut, game }: { me: Me; onSignOut: () => void; game: TableGame }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { id } = useParams() as { id: string };
  const { data } = useApi<{ group: GroupDetail }>(`/groups/${id}`);
  const group = data?.group;
  const engine = ENGINES[game];
  const limits = engine.players;
  const variant = engine.variants[0];
  const [rules, setRules] = useState<Rules>(() => engine.defaults(variant));
  const [seats, setSeats] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const cur = group?.currency ?? 'USD';

  const mine = useMemo(() => group?.players.find((p) => p.isMe)?.id, [group]);
  useEffect(() => {
    if (mine) setSeats((s) => (s.length ? s : [mine]));
  }, [mine]);
  // Blackjack: the bank defaults to the first seat and must stay seated.
  const bj = rules as BlackjackRules;
  useEffect(() => {
    if (game === 'blackjack' && !seats.includes(bj.bankPlayerId) && seats[0])
      setRules((r) => ({ ...(r as BlackjackRules), bankPlayerId: seats[0] }));
  }, [game, seats, bj.bankPlayerId]);

  const toggle = (pid: string) =>
    setSeats((s) =>
      s.includes(pid) ? s.filter((x) => x !== pid) : s.length < limits.max ? [...s, pid] : s,
    );
  const patch = (p: Partial<Rules>) => setRules((r) => ({ ...r, ...p }) as Rules);
  const enough = game === 'spades' ? seats.length === 4 : seats.length >= limits.min;

  async function start(e?: FormEvent, newTable = false) {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ game: { id: string } }>(`/groups/${id}/games`, {
        gameType: game,
        variant,
        playerIds: seats,
        rules,
        newTable,
      });
      navigate(`/games/${res.game.id}`, { replace: true });
    } catch (err) {
      const code = err instanceof ApiError ? err.code : 'network';
      if (code === 'game_running' && err instanceof ApiError) setRunning(String(err.data.gameId));
      else setError(code);
    } finally {
      setBusy(false);
    }
  }

  if (!group) return <main className="page center muted">{t('common.loading')}</main>;
  const teams = game === 'spades' && seats.length === 4 ? teamsOf(seats) : null;

  return (
    <main className="page">
      <TopBar me={me} onSignOut={onSignOut} back={`/groups/${id}`} />
      <form className="stack" onSubmit={start}>
        <h2 className="heading">{t(`games.${game}`)}</h2>
        <p className="muted">
          {group.name} · {t(`variant.${variant}`)}
        </p>
        <p className="fine">{t(`variantHelp.${variant}`)}</p>

        <h3 className="section-title">
          {game === 'spades'
            ? t('newGame.playersExact', { n: seats.length, count: 4 })
            : t('newGame.players', { n: seats.length, min: limits.min, max: limits.max })}
        </h3>
        <div className="chips wrap">
          {group.players.map((p) => {
            const seat = seats.indexOf(p.id);
            return (
              <button
                key={p.id}
                type="button"
                className={`chip player${seat >= 0 ? ' on' : ''}`}
                aria-pressed={seat >= 0}
                onClick={() => toggle(p.id)}
              >
                {seat >= 0 && <span className="seat">{seat + 1}</span>}
                {p.displayName}
              </button>
            );
          })}
          <Link className="chip add" to={`/groups/${id}`}>
            + {t('players.add')}
          </Link>
        </div>
        <p className="fine">
          {game === 'spades' ? t('newGame.spadesSeats') : t('newGame.seatHelp')}
        </p>
        {teams && (
          <p className="small">
            {t('table.team', { team: 'A' })}:{' '}
            {teams.A.map((x) => group.players.find((p) => p.id === x)?.displayName).join(' & ')}
            {' · '}
            {t('table.team', { team: 'B' })}:{' '}
            {teams.B.map((x) => group.players.find((p) => p.id === x)?.displayName).join(' & ')}
          </p>
        )}

        <h3 className="section-title">{t('newGame.rules')}</h3>
        <div className="card rules">
          {game === 'poker' && (
            <>
              <Money
                label={t('rules.buyIn')}
                value={(rules as PokerRules).buyIn}
                cur={cur}
                onChange={(v) => patch({ buyIn: v })}
              />
              <Switch
                label={t('rules.allowRebuy')}
                on={(rules as PokerRules).allowRebuy}
                onChange={(v) => patch({ allowRebuy: v })}
              />
            </>
          )}
          {game === 'blackjack' && (
            <>
              <div className="rule-row">
                <span>{t('rules.bank')}</span>
                <span className="chips wrap">
                  {seats.map((pid) => (
                    <button
                      key={pid}
                      type="button"
                      className={`chip small${bj.bankPlayerId === pid ? ' on' : ''}`}
                      onClick={() => patch({ bankPlayerId: pid })}
                    >
                      {group.players.find((p) => p.id === pid)?.displayName}
                    </button>
                  ))}
                </span>
              </div>
              <Money
                label={t('rules.bet')}
                value={bj.bet}
                cur={cur}
                onChange={(v) => patch({ bet: v })}
              />
              <div className="rule-row">
                <span>{t('rules.blackjackPays')}</span>
                <span className="chips">
                  {(['3:2', '6:5'] as const).map((x) => (
                    <button
                      key={x}
                      type="button"
                      className={`chip small${bj.blackjackPays === x ? ' on' : ''}`}
                      onClick={() => patch({ blackjackPays: x })}
                    >
                      {x}
                    </button>
                  ))}
                </span>
              </div>
              <Switch
                label={t('rules.allowSurrender')}
                on={bj.allowSurrender}
                onChange={(v) => patch({ allowSurrender: v })}
              />
            </>
          )}
          {game === 'spades' && (
            <>
              <div className="rule-row">
                <span>{t('rules.target')}</span>
                <span className="chips">
                  {[250, 300, 500].map((x) => (
                    <button
                      key={x}
                      type="button"
                      className={`chip small${(rules as SpadesRules).target === x ? ' on' : ''}`}
                      onClick={() => patch({ target: x })}
                    >
                      {x}
                    </button>
                  ))}
                </span>
              </div>
              <Num
                label={t('rules.nilBonus')}
                value={(rules as SpadesRules).nilBonus}
                onChange={(v) => patch({ nilBonus: v })}
              />
              <Num
                label={t('rules.bagLimit')}
                value={(rules as SpadesRules).bagLimit}
                onChange={(v) => patch({ bagLimit: v })}
              />
              <Num
                label={t('rules.bagPenalty')}
                value={(rules as SpadesRules).bagPenalty}
                onChange={(v) => patch({ bagPenalty: v })}
              />
              <Money
                label={t('rules.pointValue')}
                value={(rules as SpadesRules).pointValue}
                cur={cur}
                onChange={(v) => patch({ pointValue: v })}
              />
              <p className="muted small">
                {t('newGame.spadesPreview', {
                  amount: formatAmount((rules as SpadesRules).pointValue * 100, cur),
                })}
              </p>
            </>
          )}
        </div>

        <p className="fine">{t('newGame.freeGames', { count: group.freeGamesLeft })}</p>
        {running && (
          <div className="notice">
            <p>{t('newGame.running', { game: t(`games.${game}`) })}</p>
            <div className="row">
              <Link className="btn link" to={`/games/${running}`}>
                {t('newGame.joinIt')}
              </Link>
              <button className="btn link" type="button" onClick={() => start(undefined, true)}>
                {t('newGame.table2')}
              </button>
            </div>
          </div>
        )}
        {error && (
          <p className="error" role="alert">
            {t(`errors.${error}`, t('errors.network'))}
          </p>
        )}
        <button className="btn primary" type="submit" disabled={busy || !enough}>
          {busy ? t('common.wait') : t('newGame.start')}
        </button>
      </form>
      <Footer />
    </main>
  );
}

function Num({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="rule-row">
      <span>{label}</span>
      <input
        className="num"
        inputMode="numeric"
        value={value}
        onChange={(e) => onChange(Math.max(0, Math.round(Number(e.target.value) || 0)))}
      />
    </label>
  );
}

function Money({
  label,
  value,
  cur,
  onChange,
}: {
  label: string;
  value: number;
  cur: GroupDetail['currency'];
  onChange: (v: number) => void;
}) {
  const [text, setText] = useState(String(toMajor(value, cur)));
  return (
    <label className="rule-row">
      <span>{label}</span>
      <input
        className="num"
        inputMode="decimal"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(Math.max(0, toMinor(e.target.value || 0, cur)));
        }}
      />
    </label>
  );
}

function Switch({
  label,
  on,
  onChange,
}: {
  label: string;
  on: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="rule-row">
      <span>{label}</span>
      <input
        type="checkbox"
        className="switch"
        checked={on}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}
