import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type Me } from './lib/api';
import { SignIn } from './pages/SignIn';
import { PickName } from './pages/PickName';
import { Welcome } from './pages/Welcome';

export function App() {
  const { t } = useTranslation();
  const [me, setMe] = useState<Me | null | undefined>(undefined);

  useEffect(() => {
    api<{ user: Me }>('/auth/me')
      .then((r) => setMe(r.user))
      .catch(() => setMe(null));
  }, []);

  async function signOut() {
    await api('/auth/logout', {}).catch(() => undefined);
    setMe(null);
  }

  if (me === undefined) return <main className="page center muted">{t('common.loading')}</main>;
  if (me === null) return <SignIn onSignedIn={setMe} />;
  if (me.needsName) return <PickName onDone={setMe} />;
  return <Welcome me={me} onSignOut={signOut} />;
}
