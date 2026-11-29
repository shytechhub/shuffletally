import { Link, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { Me } from '../lib/api';
import { useApi } from '../lib/useApi';
import { TopBar } from '../components/TopBar';
import { Footer } from '../components/Footer';

interface InvitePreview {
  id: string;
  name: string;
  playerCount: number;
  inviteCode: string;
  alreadyMember: boolean;
}

/** Shows the group behind an invite code. Joining + claiming a name arrives in the next step. */
export function JoinGroup({ me, onSignOut }: { me: Me; onSignOut: () => void }) {
  const { t } = useTranslation();
  const { code } = useParams();
  const { data, error } = useApi<{ invite: InvitePreview }>(`/groups/invite/${code}`);
  const invite = data?.invite;

  return (
    <main className="page">
      <TopBar me={me} onSignOut={onSignOut} back="/" />
      <section className="card form">
        <h2 className="heading">{t('join.title')}</h2>
        {error && <p className="error">{t(`errors.${error}`, t('errors.network'))}</p>}
        {invite && (
          <>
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
            ) : (
              <p className="hint">{t('join.comingSoon')}</p>
            )}
          </>
        )}
      </section>
      <Footer />
    </main>
  );
}
