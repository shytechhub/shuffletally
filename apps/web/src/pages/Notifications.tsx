import { useEffect } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { api, type Me } from '../lib/api';
import { useApi } from '../lib/useApi';
import { formatAmount } from '../lib/money';
import { TopBar } from '../components/TopBar';
import { Footer } from '../components/Footer';

export interface Note {
  id: string;
  type: 'game_started' | 'game_finished' | 'name_claimed' | 'member_joined' | 'unsettled_reminder';
  groupId: string | null;
  gameId: string | null;
  data: Record<string, unknown>;
  read: boolean;
  createdAt: string;
}

/** In-app inbox (doc 08). Opening it marks everything as read. */
export function Notifications({ me, onSignOut }: { me: Me; onSignOut: () => void }) {
  const { t, i18n } = useTranslation();
  const { data } = useApi<{ unread: number; notifications: Note[] }>('/notifications');
  useEffect(() => {
    if (data?.unread) void api('/notifications/read-all', {}).catch(() => undefined);
  }, [data?.unread]);

  return (
    <main className="page">
      <TopBar me={me} onSignOut={onSignOut} back="/" />
      <h2 className="heading">{t('notes.title')}</h2>
      {!data && <p className="muted">{t('common.loading')}</p>}
      {data && data.notifications.length === 0 && <p className="muted">{t('notes.empty')}</p>}
      <ul className="stack notes">
        {data?.notifications.map((n) => {
          const d = n.data as Record<string, string | number>;
          const vars = {
            ...d,
            game: d.gameType ? t(`games.${d.gameType}`) : '',
            net:
              typeof d.net === 'number' ? formatAmount(Math.abs(d.net), d.currency as never) : '',
          };
          const key =
            n.type === 'game_finished'
              ? Number(d.net) > 0
                ? 'notes.game_finished_up'
                : Number(d.net) < 0
                  ? 'notes.game_finished_down'
                  : 'notes.game_finished_even'
              : `notes.${n.type}`;
          const to = n.gameId ? `/games/${n.gameId}` : n.groupId ? `/groups/${n.groupId}` : '/';
          return (
            <li key={n.id}>
              <Link to={to} className={`card note${n.read ? '' : ' unread'}`}>
                <span className="grow">{t(key, vars)}</span>
                <span className="fine">
                  {new Date(n.createdAt).toLocaleString(i18n.language, {
                    month: 'short',
                    day: 'numeric',
                    hour: 'numeric',
                    minute: '2-digit',
                  })}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <Footer />
    </main>
  );
}
