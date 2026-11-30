import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  ENGINES,
  POKER_STYLES,
  teamsOf,
  type BlackjackRules,
  type GameType,
  type GroupDetail,
  type GroupTheme,
  type PokerRules,
  type BridgeRules,
  type Rummy21Rules,
  type SpadesRules,
} from '@shuffletally/shared';
import { api, ApiError, type Me } from '../lib/api';
import { useApi } from '../lib/useApi';
import { useGroupTheme } from '../lib/useGroupTheme';
import { GameColors } from '../components/GameColors';
import { GearButton, jumpTo } from '../components/GearButton';
import { formatAmount, toMajor, toMinor } from '../lib/money';
import { TopBar } from '../components/TopBar';
import { Footer } from '../components/Footer';
import { RulesLink } from '../components/RulesLink';
import { NewGame } from './NewGame';

type TableGame = 'poker' | 'blackjack' | 'spades' | 'rummy21' | 'bridge';
/** Four players in two partnerships, seats 1 & 3 vs 2 & 4. */
const PARTNER_GAMES = new Set(['spades', 'bridge']);
type Rules = PokerRules | BlackjackRules | SpadesRules | Rummy21Rules | BridgeRules;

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
  const [theme, setTheme] = useState<GroupTheme | null>(null);
  const [colorsKey, setColorsKey] = useState(0);
  const shownTheme: GroupTheme | null = group
    ? (theme ?? group.gameThemes?.[game] ?? { tableColor: group.tableColor, accent: group.accent })
    : null;
  useGroupTheme(shownTheme);
  const engine = ENGINES[game];
  const limits = engine.players;
  const variant = engine.variants[0];
  const [rules, setRules] = useState<Rules>(() => engine.defaults(variant));
  const [saveDefaults, setSaveDefaults] = useState(true);
  // Pre-fill from the group's saved house rules once the group loads.
  const saved = data?.group.houseRules?.[game];
  useEffect(() => {
    if (saved) setRules((r) => ({ ...r, ...saved, game, variant }) as Rules);
  }, [saved, game, variant]);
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
  const enough = PARTNER_GAMES.has(game) ? seats.length === 4 : seats.length >= limits.min;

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
        theme: shownTheme,
        saveDefaults,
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
  const teams = PARTNER_GAMES.has(game) && seats.length === 4 ? teamsOf(seats) : null;

  return (
    <main className="page">
      <TopBar me={me} onSignOut={onSignOut} back={`/groups/${id}`} />
      <form className="stack" onSubmit={start}>
        <div className="row">
          <h2 className="heading">{t(`games.${game}`)}</h2>
          <span className="title-actions">
            <RulesLink className="rules-link" game={game}>
              ⓘ {t('rulebook.open')}
            </RulesLink>
            <GearButton
              label={t('newGame.colors')}
              onClick={() => {
                setColorsKey((k) => k + 1);
                jumpTo('game-colors');
              }}
            />
          </span>
        </div>
        <p className="muted">
          {group.name} · {t(`variant.${variant}`)}
        </p>
        <p className="fine">{t(`variantHelp.${variant}`)}</p>

        <h3 className="section-title">
          {PARTNER_GAMES.has(game)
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
          {game === 'bridge'
            ? t('newGame.bridgeSeats')
            : game === 'spades'
              ? t('newGame.spadesSeats')
              : t('newGame.seatHelp')}
        </p>
        {teams && (
          <p className="small">
            {game === 'bridge' ? t('table.ns') : t('table.team', { team: 'A' })}:{' '}
            {teams.A.map((x) => group.players.find((p) => p.id === x)?.displayName).join(' & ')}
            {' · '}
            {game === 'bridge' ? t('table.ew') : t('table.team', { team: 'B' })}:{' '}
            {teams.B.map((x) => group.players.find((p) => p.id === x)?.displayName).join(' & ')}
          </p>
        )}

        <h3 className="section-title">{t('newGame.rules')}</h3>
        <div className="card rules">
          {game === 'poker' && (
            <PokerRulesForm rules={rules as PokerRules} cur={cur} patch={patch} />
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
          {game === 'bridge' && (
            <>
              <Money
                label={t('rules.pointValue')}
                value={(rules as BridgeRules).pointValue}
                cur={cur}
                onChange={(v) => patch({ pointValue: v })}
              />
              <p className="muted small">
                {t('newGame.bridgePreview', {
                  amount: formatAmount((rules as BridgeRules).pointValue * 620, cur),
                })}
              </p>
            </>
          )}
          {game === 'rummy21' && (
            <>
              <Num
                label={t('rules.drop')}
                value={(rules as Rummy21Rules).drop}
                onChange={(v) => patch({ drop: v })}
              />
              <Num
                label={t('rules.middleDrop')}
                value={(rules as Rummy21Rules).middleDrop}
                onChange={(v) => patch({ middleDrop: v })}
              />
              <Num
                label={t('rules.fullCount')}
                value={(rules as Rummy21Rules).fullCount}
                onChange={(v) => patch({ fullCount: v })}
              />
              <Money
                label={t('rules.pointValue')}
                value={(rules as Rummy21Rules).pointValue}
                cur={cur}
                onChange={(v) => patch({ pointValue: v })}
              />
              <p className="muted small">
                {t('newGame.r21Preview', {
                  amount: formatAmount((rules as Rummy21Rules).pointValue * 100, cur),
                })}
              </p>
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

        <label className="check-row">
          <input
            type="checkbox"
            checked={saveDefaults}
            onChange={(e) => setSaveDefaults(e.target.checked)}
          />
          <span>{t('newGame.saveDefaults')}</span>
        </label>
        {shownTheme && (
          <GameColors
            theme={shownTheme}
            onChange={setTheme}
            groupId={id}
            game={game}
            openKey={colorsKey}
          />
        )}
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
      <Footer game={game} />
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

function PokerRulesForm({
  rules,
  cur,
  patch,
}: {
  rules: PokerRules;
  cur: GroupDetail['currency'];
  patch: (p: Partial<PokerRules>) => void;
}) {
  const { t } = useTranslation();
  const hasExtras = Boolean(
    rules.maxRebuys ||
    rules.rebuyUntil ||
    rules.chipsPerBuyIn ||
    rules.blinds ||
    rules.notes ||
    rules.miscount === 'recount',
  );
  const [opened, setMore] = useState(false);
  const more = opened || hasExtras;
  return (
    <>
      <div className="rule-row stacked">
        <span>{t('rules.pokerStyle')}</span>
        <span className="chips wrap" role="radiogroup" aria-label={t('rules.pokerStyle')}>
          {POKER_STYLES.map((x) => (
            <button
              key={x}
              type="button"
              role="radio"
              aria-checked={(rules.style ?? 'holdem') === x}
              className={`chip small${(rules.style ?? 'holdem') === x ? ' on' : ''}`}
              onClick={() => patch({ style: x })}
            >
              {t(`pokerStyle.${x}`)}
            </button>
          ))}
        </span>
      </div>
      <Money
        label={t('rules.buyIn')}
        value={rules.buyIn}
        cur={cur}
        onChange={(v) => patch({ buyIn: v })}
      />
      <Switch
        label={t('rules.allowRebuy')}
        on={rules.allowRebuy}
        onChange={(v) => patch({ allowRebuy: v })}
      />
      {!more && (
        <button className="btn link" type="button" onClick={() => setMore(true)}>
          {t('rules.moreHouseRules')}
        </button>
      )}
      {more && (
        <>
          {rules.allowRebuy && (
            <>
              <label className="rule-row">
                <span>
                  {t('rules.maxRebuys')}
                  <span className="fine block">{t('rules.maxRebuysHelp')}</span>
                </span>
                <input
                  className="num"
                  inputMode="numeric"
                  value={rules.maxRebuys || ''}
                  placeholder="∞"
                  onChange={(e) =>
                    patch({
                      maxRebuys: Math.max(0, Math.min(50, Math.round(Number(e.target.value) || 0))),
                    })
                  }
                />
              </label>
              <label className="rule-row">
                <span>{t('rules.rebuyUntil')}</span>
                <span className="row tight">
                  <input
                    type="time"
                    className="num time"
                    value={rules.rebuyUntil ?? ''}
                    onChange={(e) => patch({ rebuyUntil: e.target.value || null })}
                  />
                  {rules.rebuyUntil && (
                    <button
                      className="btn small link"
                      type="button"
                      onClick={() => patch({ rebuyUntil: null })}
                    >
                      {t('rules.clear')}
                    </button>
                  )}
                </span>
              </label>
            </>
          )}
          <label className="rule-row">
            <span>
              {t('rules.chipsPerBuyIn')}
              <span className="fine block">{t('rules.chipsPerBuyInHelp')}</span>
            </span>
            <input
              className="num"
              inputMode="numeric"
              value={rules.chipsPerBuyIn || ''}
              placeholder="—"
              onChange={(e) =>
                patch({ chipsPerBuyIn: Math.max(0, Math.round(Number(e.target.value) || 0)) })
              }
            />
          </label>
          {rules.chipsPerBuyIn > 0 && (
            <p className="small muted">
              {t('rules.chipsPreview', {
                chips: rules.chipsPerBuyIn.toLocaleString(),
                amount: formatAmount(rules.buyIn, cur),
              })}
            </p>
          )}
          <label className="rule-row">
            <span>{t('rules.blinds')}</span>
            <input
              className="num wide"
              maxLength={20}
              placeholder="10/20"
              value={rules.blinds}
              onChange={(e) => patch({ blinds: e.target.value })}
            />
          </label>
          <div className="rule-row stacked">
            <span>{t('rules.miscount')}</span>
            <span className="chips wrap">
              {(['split', 'recount'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`chip small${rules.miscount === m ? ' on' : ''}`}
                  onClick={() => patch({ miscount: m })}
                >
                  {t(`rules.miscount_${m}`)}
                </button>
              ))}
            </span>
          </div>
          <label className="rule-row stacked">
            <span>{t('rules.notes')}</span>
            <textarea
              className="notes-input"
              maxLength={300}
              rows={3}
              placeholder={t('rules.notesPlaceholder')}
              value={rules.notes}
              onChange={(e) => patch({ notes: e.target.value })}
            />
          </label>
        </>
      )}
    </>
  );
}
