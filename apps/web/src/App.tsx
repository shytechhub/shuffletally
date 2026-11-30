import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { useTranslation } from 'react-i18next';
import { api, type Me } from './lib/api';
import { SignIn } from './pages/SignIn';
import { PickName } from './pages/PickName';
import { Welcome } from './pages/Welcome';
import { CreateGroup } from './pages/CreateGroup';
import { GroupPage } from './pages/GroupPage';
import { JoinGroup } from './pages/JoinGroup';
import { NewGameRoute } from './pages/NewTableGame';
import { Notifications } from './pages/Notifications';
import { RuleBook } from './pages/RuleBook';
import { Scoreboard } from './pages/Scoreboard';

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
  // Signed-out users see sign-in on any URL; the URL (e.g. /join/CODE) is kept for afterwards.
  if (me === null) return <SignIn onSignedIn={setMe} />;
  if (me.needsName) return <PickName onDone={setMe} />;

  const props = { me, onSignOut: signOut };
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Welcome {...props} />} />
        <Route path="/groups/new" element={<CreateGroup {...props} />} />
        <Route path="/groups/:id" element={<GroupPage {...props} />} />
        <Route path="/join/:code" element={<JoinGroup {...props} />} />
        <Route path="/groups/:id/new/:game" element={<NewGameRoute {...props} />} />
        <Route path="/games/:gameId" element={<Scoreboard {...props} />} />
        <Route path="/rules" element={<RuleBook {...props} />} />
        <Route path="/rules/:game" element={<RuleBook {...props} />} />
        <Route path="/notifications" element={<Notifications {...props} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
