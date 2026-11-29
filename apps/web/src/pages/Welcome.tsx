import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GAME_TYPES, GAME_SUITS, type HealthResponse } from '@shuffletally/shared';
import type { Me } from '../lib/api';

const RED_SUITS = new Set(['♥', '♦']);

export function Welcome({ me, onSignOut }: { me: Me; onSignOut: () => void }) {
  const { t } = useTranslation();
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json() as Promise<HealthResponse>)
      .then(setHealth)
      .catch(() => setFailed(true));
  }, []);

  return (
    <main className="page">
      <header className="topbar">
        <div>
          <h1 className="brand">
            Shuffle<span>Tally</span>
          </h1>
          <p className="tagline">
            {t('app.tagline')} · {t('welcome.hi', { name: me.displayName })}
          </p>
        </div>
        <button className="btn ghost" type="button" onClick={onSignOut}>
          {t('signIn.signOut')}
        </button>
      </header>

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

      <footer className="footer">{t('legal.noMoney')}</footer>
    </main>
  );
}
