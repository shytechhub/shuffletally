import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  GAME_TYPES,
  GAME_SUITS,
  type GroupSummary,
  type HealthResponse,
} from '@shuffletally/shared';
import type { Me } from '../lib/api';
import { useApi } from '../lib/useApi';
import { TopBar } from '../components/TopBar';
import { Footer } from '../components/Footer';

const RED_SUITS = new Set(['♥', '♦']);

export function Welcome({ me, onSignOut }: { me: Me; onSignOut: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [code, setCode] = useState('');
  const { data } = useApi<{ groups: GroupSummary[] }>('/groups');
  const groups = data?.groups ?? [];

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json() as Promise<HealthResponse>)
      .then(setHealth)
      .catch(() => setFailed(true));
  }, []);

  function join(e: FormEvent) {
    e.preventDefault();
    const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (clean.length === 7) navigate(`/join/${clean.slice(0, 3)}-${clean.slice(3)}`);
  }

  return (
    <main className="page">
      <TopBar me={me} onSignOut={onSignOut} />

      <section className="stack">
        <h2 className="section-title">{t('groups.yourGroups')}</h2>
        {groups.map((g) => (
          <Link key={g.id} to={`/groups/${g.id}`} className="card group-card">
            <span className="avatar" aria-hidden="true">
              {g.name[0]}
            </span>
            <span className="grow">
              <strong>{g.name}</strong>
              <span className="muted small">
                {t('groups.playerCount', { count: g.playerCount })} · {t(`currency.${g.currency}`)}
              </span>
            </span>
            {g.role === 'admin' && <span className="badge">{t('groups.admin')}</span>}
          </Link>
        ))}
        {data && groups.length === 0 && <p className="muted">{t('groups.none')}</p>}
        <div className="two">
          <Link to="/groups/new" className="btn primary as-link">
            + {t('groups.create')}
          </Link>
          <form onSubmit={join} className="join-inline">
            <input
              aria-label={t('groups.inviteCode')}
              placeholder={t('groups.codePlaceholder')}
              value={code}
              maxLength={8}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
            />
            <button
              className="btn secondary"
              type="submit"
              disabled={code.replace(/[^A-Za-z0-9]/g, '').length !== 7}
            >
              {t('groups.join')}
            </button>
          </form>
        </div>
      </section>

      <h2 className="heading">{t('welcome.heading')}</h2>
      <div className="tiles">
        {GAME_TYPES.map((game) => {
          const suit = GAME_SUITS[game];
          return (
            <button key={game} type="button" className="tile" title={t('welcome.comingSoon')}>
              <span className={`suit${RED_SUITS.has(suit) ? ' red' : ''}`} aria-hidden="true">
                {suit}
              </span>
              {t(`games.${game}`)}
            </button>
          );
        })}
      </div>

      <div className="status" role="status">
        {!health && !failed && t('status.checking')}
        {(health || failed) && (
          <>
            {t('status.server')}:{' '}
            <span className={health?.ok ? 'ok' : 'bad'}>
              {health?.ok ? t('status.ok') : t('status.down')}
            </span>
            {' · '}
            {t('status.database')}:{' '}
            <span className={health?.db ? 'ok' : 'bad'}>
              {health?.db ? t('status.ok') : t('status.down')}
            </span>
          </>
        )}
      </div>

      <Footer />
    </main>
  );
}
