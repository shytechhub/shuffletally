import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { Me } from '../lib/api';

export function TopBar({ me, onSignOut, back }: { me: Me; onSignOut: () => void; back?: string }) {
  const { t } = useTranslation();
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
      <button className="btn ghost" type="button" onClick={onSignOut}>
        {t('signIn.signOut')}
      </button>
    </header>
  );
}
