import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { api, type Me } from '../lib/api';

/** Unread count for the bell; checked on load and every minute. */
function useUnread() {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    let alive = true;
    const check = () =>
      api<{ unread: number }>('/notifications')
        .then((r) => alive && setUnread(r.unread))
        .catch(() => undefined);
    void check();
    const id = setInterval(check, 60_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);
  return unread;
}

export function TopBar({ me, onSignOut, back }: { me: Me; onSignOut: () => void; back?: string }) {
  const { t } = useTranslation();
  const unread = useUnread();
  return (
    <header className="topbar">
      <div>
        {back ? (
          <Link to={back} className="back">
            ← {t('common.back')}
          </Link>
        ) : (
          <h1 className="brand">
            Shuffle<span>Tally</span>
          </h1>
        )}
        {!back && (
          <p className="tagline">
            {t('app.tagline')} · {t('welcome.hi', { name: me.displayName })}
          </p>
        )}
      </div>
      <div className="topbar-actions">
        <Link
          to="/notifications"
          className="bell"
          aria-label={unread ? t('notes.bellUnread', { count: unread }) : t('notes.title')}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16Z" />
            <path d="M10 20a2 2 0 0 0 4 0" />
          </svg>
          {unread > 0 && <span className="bell-badge">{unread > 9 ? '9+' : unread}</span>}
        </Link>
        <button className="btn ghost" type="button" onClick={onSignOut}>
          {t('signIn.signOut')}
        </button>
      </div>
    </header>
  );
}
