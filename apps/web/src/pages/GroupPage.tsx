import { useEffect, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import QRCode from 'qrcode';
import type { GameSummary, GroupDetail, GroupTheme } from '@shuffletally/shared';
import type { Me } from '../lib/api';
import { AddPlayer } from '../components/AddPlayer';
import { GroupSettings } from '../components/GroupSettings';
import { GearButton, ShareButton, jumpTo } from '../components/GearButton';
import { LeaveGroup } from '../components/LeaveGroup';
import { GameTiles } from '../components/GameTiles';
import { useApi } from '../lib/useApi';
import { useGroupTheme } from '../lib/useGroupTheme';
import { currencySymbol } from '../lib/currency';
import { timeOfDay } from '../lib/time';
import { TopBar } from '../components/TopBar';
import { Footer } from '../components/Footer';

export function GroupPage({ me, onSignOut }: { me: Me; onSignOut: () => void }) {
  const { t } = useTranslation();
  const { id } = useParams();
  const { data, error, reload } = useApi<{ group: GroupDetail }>(`/groups/${id}`);
  const group = data?.group;
  const [preview, setPreview] = useState<GroupTheme | null>(null);
  const [settingsKey, setSettingsKey] = useState(0);
  useGroupTheme(preview ?? group);
  const navigate = useNavigate();
  const { data: gamesData } = useApi<{ games: GameSummary[] }>(`/groups/${id}/games`);
  const games = gamesData?.games ?? [];
  const live = games.filter((g) => g.status !== 'finished');
  const past = games.filter((g) => g.status === 'finished').slice(0, 10);
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmUndo, setConfirmUndo] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const isAdmin = group?.role === 'admin';

  async function undoClaim(playerId: string) {
    setActionError(null);
    try {
      await api(`/groups/${id}/players/${playerId}/unclaim`, {});
      setConfirmUndo(null);
      reload();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.code : 'network');
    }
  }

  const link = group ? `${window.location.origin}/join/${group.inviteCode}` : '';

  useEffect(() => {
    if (!link) return;
    QRCode.toDataURL(link, { margin: 1, width: 360, color: { dark: '#0E2A20', light: '#FFFFFF' } })
      .then(setQr)
      .catch(() => setQr(null));
  }, [link]);

  async function share() {
    if (!group) return;
    const text = t('groups.shareText', { name: group.name, code: group.inviteCode });
    if (navigator.share) {
      await navigator.share({ title: group.name, text, url: link }).catch(() => undefined);
      return;
    }
    await navigator.clipboard?.writeText(`${text} ${link}`).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <main className="page">
      <TopBar me={me} onSignOut={onSignOut} back="/" />
      {error && <p className="error">{t(`errors.${error}`, t('errors.network'))}</p>}
      {group && (
        <>
          <header>
            <p className="section-title eyebrow">{t('groups.info')}</p>
            <div className="title-row">
              <h2 className="heading">{group.name}</h2>
              <span className="title-actions">
                {copied && (
                  <span className="copied-note" role="status">
                    {t('groups.copied')}
                  </span>
                )}
                <ShareButton label={t('groups.shareInvite')} onClick={share} />
                {isAdmin && (
                  <GearButton
                    label={t('settings.title')}
                    onClick={() => {
                      setSettingsKey((k) => k + 1);
                      jumpTo('group-settings');
                    }}
                  />
                )}
              </span>
            </div>
            <p className="muted">
              {t('groups.playerCount', { count: group.players.length })} ·{' '}
              {currencySymbol(group.currency)} {t(`currency.${group.currency}`)} ·{' '}
              {t('groups.freeGamesLeft', { count: group.freeGamesLeft })}
            </p>
          </header>

          <section className="stack">
            <h3 className="section-title">
              {live.length ? t('play.joinOrStart') : t('play.start')}
            </h3>
            {live.map((g) => (
              <Link key={g.id} to={`/games/${g.id}`} className="card live-banner">
                <span className="live-dot" aria-hidden="true" />
                <span className="grow">
                  <strong>
                    {t(`games.${g.gameType}`)} · {t(`variant.${g.variant}`)}
                  </strong>
                  <span className="muted small">
                    {g.status === 'paused' ? t('play.paused') : t('board.live')} ·{' '}
                    {t('board.started', { time: timeOfDay(g.startedAt) })} · {g.tableLabel} ·{' '}
                    {t('groups.playerCount', { count: g.playerCount })}
                  </span>
                </span>
                <span className="badge">
                  {t(g.status === 'paused' ? 'board.resume' : 'play.join')}
                </span>
              </Link>
            ))}
            <GameTiles
              onPick={(g) => navigate(`/groups/${id}/new/${g}`)}
              accents={Object.fromEntries(
                Object.entries(group.gameThemes ?? {}).map(([g, th]) => [g, th!.accent]),
              )}
            />
          </section>

          {past.length > 0 && (
            <section className="stack">
              <h3 className="section-title">{t('play.history')}</h3>
              <ul className="card list">
                {past.map((g) => (
                  <li key={g.id}>
                    <Link to={`/games/${g.id}`} className="history-row">
                      <span className="grow">
                        {t(`games.${g.gameType}`)} · {t(`variant.${g.variant}`)}
                        <span className="muted small">
                          {new Date(g.startedAt).toLocaleDateString(undefined, {
                            month: 'short',
                            day: 'numeric',
                          })}{' '}
                          · {t('groups.playerCount', { count: g.playerCount })}
                        </span>
                      </span>
                      <span className="muted">›</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="card invite">
            <h3 className="section-title">{t('groups.inviteTitle')}</h3>
            <div className="code-big" aria-label={t('groups.inviteCode')}>
              {group.inviteCode}
            </div>
            {qr && <img className="qr" src={qr} alt={t('groups.qrAlt', { name: group.name })} />}
            <p className="fine">{t('groups.inviteHelp')}</p>
            <button className="btn primary" type="button" onClick={share}>
              {copied ? t('groups.copied') : t('groups.share')}
            </button>
          </section>

          <section className="stack">
            <h3 className="section-title">{t('groups.players')}</h3>
            <ul className="card list">
              {group.players.map((p) => (
                <li key={p.id}>
                  <span className="avatar small" aria-hidden="true">
                    {p.displayName[0]}
                  </span>
                  <span className="grow">
                    {p.displayName}
                    <span className="muted small">
                      {[
                        p.isAdmin ? t('groups.admin') : null,
                        p.claimed ? null : t('groups.guest'),
                        isAdmin && p.hasPhone && !p.claimed ? t('players.phoneSaved') : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                  {p.isMe && <span className="badge">{t('groups.you')}</span>}
                  {isAdmin &&
                    p.claimed &&
                    !p.isMe &&
                    !p.isAdmin &&
                    (confirmUndo === p.id ? (
                      <span className="inline-actions">
                        <button
                          className="btn link danger"
                          type="button"
                          onClick={() => undoClaim(p.id)}
                        >
                          {t('players.confirmUndo')}
                        </button>
                        <button
                          className="btn link"
                          type="button"
                          onClick={() => setConfirmUndo(null)}
                        >
                          {t('common.cancel')}
                        </button>
                      </span>
                    ) : (
                      <button
                        className="btn link"
                        type="button"
                        onClick={() => setConfirmUndo(p.id)}
                      >
                        {t('players.undoClaim')}
                      </button>
                    ))}
                </li>
              ))}
            </ul>
            {confirmUndo && <p className="fine">{t('players.undoHelp')}</p>}
            {actionError && (
              <p className="error">{t(`errors.${actionError}`, t('errors.network'))}</p>
            )}
            {isAdmin && <AddPlayer groupId={group.id} onAdded={reload} />}
          </section>

          <section className="stack">
            {isAdmin && (
              <GroupSettings
                key={`${group.name}-${group.currency}-${group.tableColor}-${group.accent}`}
                group={group}
                onSaved={reload}
                onPreview={setPreview}
                openKey={settingsKey}
              />
            )}
            <LeaveGroup groupId={group.id} isAdmin={isAdmin} />
          </section>
        </>
      )}
      <Footer />
    </main>
  );
}
