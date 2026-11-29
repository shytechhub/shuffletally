import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { PLAYER_NAME_MAX, type InvitePreview } from '@shuffletally/shared';
import { api, ApiError, type Me } from '../lib/api';
import { useApi } from '../lib/useApi';
import { TopBar } from '../components/TopBar';
import { Footer } from '../components/Footer';

/** Join from an invite: "Which one is you?" or add yourself as a new name. */
export function JoinGroup({ me, onSignOut }: { me: Me; onSignOut: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { code } = useParams();
  const { data, error, reload } = useApi<{ invite: InvitePreview }>(`/groups/invite/${code}`);
  const invite = data?.invite;
  const [picked, setPicked] = useState<string | null>(null);
  const [addingNew, setAddingNew] = useState(false);
  const [newName, setNewName] = useState(me.displayName ?? '');
  const [busy, setBusy] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<string | null>(null);

  const autoMatch = invite?.players.find((p) => p.matchesMe);

  function choose(playerId: string | null) {
    setAddingNew(playerId === null);
    setPicked(playerId);
    setJoinError(null);
    setSuggestion(null);
  }
  const choosable = invite?.players.filter((p) => !p.claimed && !p.reserved) ?? [];

  async function join(e?: FormEvent) {
    e?.preventDefault();
    if (!invite) return;
    setBusy(true);
    setJoinError(null);
    setSuggestion(null);
    try {
      const body = autoMatch ? {} : addingNew ? { newName } : { playerId: picked };
      const res = await api<{ groupId: string }>(`/groups/invite/${invite.inviteCode}/join`, body);
      navigate(`/groups/${res.groupId}`, { replace: true });
    } catch (err) {
      const codeName = err instanceof ApiError ? err.code : 'network';
      setJoinError(codeName);
      if (codeName === 'already_claimed') {
        setPicked(null);
        reload();
      }
      if (codeName === 'name_taken' && err instanceof ApiError) {
        const s = err.data.suggestion;
        if (typeof s === 'string') setSuggestion(s);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page">
      <TopBar me={me} onSignOut={onSignOut} back="/" />
      {error && <p className="error">{t(`errors.${error}`, t('errors.network'))}</p>}
      {invite && (
        <section className="card form">
          <div className="group-card plain">
            <span className="avatar" aria-hidden="true">
              {invite.name[0]}
            </span>
            <span className="grow">
              <strong>{invite.name}</strong>
              <span className="muted small">
                {t('groups.playerCount', { count: invite.playerCount })} · {invite.inviteCode}
              </span>
            </span>
          </div>

          {invite.alreadyMember ? (
            <Link className="btn primary as-link" to={`/groups/${invite.id}`}>
              {t('join.open')}
            </Link>
          ) : autoMatch ? (
            <>
              <p className="hint">{t('join.autoMatch', { name: autoMatch.displayName })}</p>
              <button className="btn primary" type="button" onClick={() => join()} disabled={busy}>
                {t('join.continueAs', { name: autoMatch.displayName })}
              </button>
            </>
          ) : (
            <form className="stack" onSubmit={join}>
              <h2 className="heading">{t('join.whichOne')}</h2>
              <p className="muted">{t('join.whichHelp')}</p>
              <ul className="pick-list" role="radiogroup" aria-label={t('join.whichOne')}>
                {invite.players.map((p) => {
                  const disabled = p.claimed || p.reserved;
                  const selected = !addingNew && picked === p.id;
                  return (
                    <li key={p.id}>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        className={`pick${selected ? ' selected' : ''}`}
                        disabled={disabled}
                        onClick={() => choose(p.id)}
                      >
                        <span className="avatar small" aria-hidden="true">
                          {p.displayName[0]}
                        </span>
                        <span className="grow">{p.displayName}</span>
                        <span className="muted small">
                          {p.claimed
                            ? t('join.claimed')
                            : p.reserved
                              ? t('join.reserved')
                              : selected
                                ? t('join.thatsMe')
                                : t('join.available')}
                        </span>
                      </button>
                    </li>
                  );
                })}
                <li>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={addingNew}
                    className={`pick new${addingNew ? ' selected' : ''}`}
                    disabled={invite.full}
                    onClick={() => choose(null)}
                  >
                    <span className="grow">+ {t('join.imNew')}</span>
                  </button>
                </li>
              </ul>

              {addingNew && (
                <label className="field">
                  <span>{t('join.yourName')}</span>
                  <input
                    value={newName}
                    maxLength={PLAYER_NAME_MAX}
                    onChange={(e) => setNewName(e.target.value)}
                    autoFocus
                  />
                  <span className="fine">{t('join.uniqueHelp')}</span>
                </label>
              )}

              {invite.full && <p className="hint">{t('errors.group_full')}</p>}
              {joinError && (
                <p className="error" role="alert">
                  {t(`errors.${joinError}`, t('errors.network'))}
                </p>
              )}
              {suggestion && (
                <button
                  className="btn link"
                  type="button"
                  onClick={() => {
                    setNewName(suggestion);
                    setSuggestion(null);
                    setJoinError(null);
                  }}
                >
                  {t('join.useSuggestion', { name: suggestion })}
                </button>
              )}

              <button
                className="btn primary"
                type="submit"
                disabled={busy || (addingNew ? !newName.trim() : !picked)}
              >
                {busy
                  ? t('common.wait')
                  : addingNew
                    ? t('join.joinAsNew', { name: newName.trim() || '…' })
                    : picked
                      ? t('join.continueAs', {
                          name: invite.players.find((p) => p.id === picked)?.displayName,
                        })
                      : t('join.pickFirst')}
              </button>
              {choosable.length === 0 && !addingNew && <p className="fine">{t('join.noneFree')}</p>}
            </form>
          )}
        </section>
      )}
      <Footer />
    </main>
  );
}
