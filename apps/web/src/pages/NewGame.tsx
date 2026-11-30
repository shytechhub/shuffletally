import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  PLAYER_LIMITS,
  RUMMY_VARIANTS,
  defaultRules,
  type GroupDetail,
  type GroupTheme,
  type RummyGame,
  type RummyRules,
  type RummyVariant,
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

/** Set up a Rummy game: variant, who's playing (seat order = tap order), house rules. */
export function NewGame({ me, onSignOut }: { me: Me; onSignOut: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { id, game } = useParams() as { id: string; game: RummyGame };
  const { data } = useApi<{ group: GroupDetail }>(`/groups/${id}`);
  const group = data?.group;
  const [theme, setTheme] = useState<GroupTheme | null>(null);
  const [colorsKey, setColorsKey] = useState(0);
  const [saveDefaults, setSaveDefaults] = useState(true);
  // Pre-fill this group's saved Rummy house rules once.
  const savedRules = group?.houseRules?.[game] as RummyRules | undefined;
  useEffect(() => {
    if (savedRules?.variant) {
      setVariant(savedRules.variant);
      setRules(savedRules);
    }
  }, [savedRules]);
  const shownTheme: GroupTheme | null = group
    ? (theme ?? group.gameThemes?.[game] ?? { tableColor: group.tableColor, accent: group.accent })
    : null;
  useGroupTheme(shownTheme);
  const [variant, setVariant] = useState<RummyVariant>('points');
  const [rules, setRules] = useState<RummyRules>(() => defaultRules(game, 'points'));
  const [seats, setSeats] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const [runningPaused, setRunningPaused] = useState(false);
  const limits = PLAYER_LIMITS[game];
  const cur = group?.currency ?? 'USD';

  // Pre-select me once the group loads.
  const mine = useMemo(() => group?.players.find((p) => p.isMe)?.id, [group]);
  useEffect(() => {
    if (mine) setSeats((s) => (s.length ? s : [mine]));
  }, [mine]);

  function pickVariant(v: RummyVariant) {
    setVariant(v);
    setRules((r) => ({ ...defaultRules(game, v), entry: r.entry, pointValue: r.pointValue }));
  }
  const toggle = (pid: string) =>
    setSeats((s) =>
      s.includes(pid) ? s.filter((x) => x !== pid) : s.length < limits.max ? [...s, pid] : s,
    );
  const setNum = (k: keyof RummyRules, v: string) =>
    setRules((r) => ({ ...r, [k]: Math.max(0, Math.round(Number(v) || 0)) }));
  const setMoney = (k: 'entry' | 'pointValue', v: string) =>
    setRules((r) => ({ ...r, [k]: Math.max(0, toMinor(v || 0, cur)) }));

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
      if (code === 'game_running' && err instanceof ApiError) {
        setRunning(String(err.data.gameId));
        setRunningPaused(err.data.status === 'paused');
      } else setError(code);
    } finally {
      setBusy(false);
    }
  }

  if (!group) return <main className="page center muted">{t('common.loading')}</main>;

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
        <p className="muted">{group.name}</p>

        <div className="chips" role="radiogroup" aria-label={t('newGame.variant')}>
          {RUMMY_VARIANTS[game].map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={variant === v}
              className={`chip${variant === v ? ' on' : ''}`}
              onClick={() => pickVariant(v)}
            >
              {t(`variant.${v}`)}
            </button>
          ))}
        </div>
        <p className="fine">{t(`variantHelp.${variant}`)}</p>

        <h3 className="section-title">
          {t('newGame.players', { n: seats.length, min: limits.min, max: limits.max })}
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
        <p className="fine">{t('newGame.seatHelp')}</p>

        <h3 className="section-title">{t('newGame.rules')}</h3>
        <div className="card rules">
          <NumRow label={t('rules.drop')} value={rules.drop} onChange={(v) => setNum('drop', v)} />
          <NumRow
            label={t('rules.middleDrop')}
            value={rules.middleDrop}
            onChange={(v) => setNum('middleDrop', v)}
          />
          <NumRow
            label={t('rules.fullCount')}
            value={rules.fullCount}
            onChange={(v) => setNum('fullCount', v)}
          />
          {variant === 'pool' && (
            <>
              <div className="rule-row">
                <span>{t('rules.poolLimit')}</span>
                <span className="chips">
                  {[101, 201].map((l) => (
                    <button
                      key={l}
                      type="button"
                      className={`chip small${rules.poolLimit === l ? ' on' : ''}`}
                      onClick={() => setRules((r) => ({ ...r, poolLimit: l }))}
                    >
                      {l}
                    </button>
                  ))}
                </span>
              </div>
              <MoneyRow
                label={t('rules.entry')}
                minor={rules.entry}
                cur={cur}
                onChange={(v) => setMoney('entry', v)}
              />
              <label className="rule-row">
                <span>{t('rules.allowRejoin')}</span>
                <input
                  type="checkbox"
                  className="switch"
                  checked={rules.allowRejoin}
                  onChange={(e) => setRules((r) => ({ ...r, allowRejoin: e.target.checked }))}
                />
              </label>
            </>
          )}
          {variant !== 'pool' && (
            <MoneyRow
              label={t('rules.pointValue')}
              minor={rules.pointValue}
              cur={cur}
              onChange={(v) => setMoney('pointValue', v)}
            />
          )}
          {variant === 'deals' && (
            <NumRow
              label={t('rules.deals')}
              value={rules.deals}
              onChange={(v) => setNum('deals', v)}
            />
          )}
        </div>
        {variant === 'pool' && seats.length > 0 && (
          <p className="muted small">
            {t('newGame.potPreview', {
              pot: formatAmount(rules.entry * seats.length, cur),
              n: seats.length,
            })}
          </p>
        )}
        {shownTheme && (
          <GameColors
            theme={shownTheme}
            onChange={setTheme}
            groupId={id}
            game={game}
            openKey={colorsKey}
          />
        )}
        <label className="check-row">
          <input
            type="checkbox"
            checked={saveDefaults}
            onChange={(e) => setSaveDefaults(e.target.checked)}
          />
          <span>{t('newGame.saveDefaults')}</span>
        </label>
        <p className="fine">{t('newGame.freeGames', { count: group.freeGamesLeft })}</p>

        {running && (
          <div className="notice">
            <p>
              {t(runningPaused ? 'newGame.paused' : 'newGame.running', {
                game: t(`games.${game}`),
              })}
            </p>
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
        <button className="btn primary" type="submit" disabled={busy || seats.length < limits.min}>
          {busy ? t('common.wait') : t('newGame.start')}
        </button>
      </form>
      <Footer game={game} />
    </main>
  );
}

function NumRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: string) => void;
}) {
  return (
    <label className="rule-row">
      <span>{label}</span>
      <input
        className="num"
        type="number"
        inputMode="numeric"
        min={0}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

function MoneyRow({
  label,
  minor,
  cur,
  onChange,
}: {
  label: string;
  minor: number;
  cur: Parameters<typeof toMajor>[1];
  onChange: (v: string) => void;
}) {
  const [text, setText] = useState(String(toMajor(minor, cur)));
  return (
    <label className="rule-row">
      <span>{label}</span>
      <input
        className="num"
        type="number"
        inputMode="decimal"
        min={0}
        step={cur === 'PTS' ? 1 : 0.01}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(e.target.value);
        }}
      />
    </label>
  );
}
