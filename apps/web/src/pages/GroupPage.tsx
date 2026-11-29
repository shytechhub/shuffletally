import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import QRCode from 'qrcode';
import type { GroupDetail } from '@shuffletally/shared';
import type { Me } from '../lib/api';
import { useApi } from '../lib/useApi';
import { currencySymbol } from '../lib/currency';
import { TopBar } from '../components/TopBar';
import { Footer } from '../components/Footer';

export function GroupPage({ me, onSignOut }: { me: Me; onSignOut: () => void }) {
  const { t } = useTranslation();
  const { id } = useParams();
  const { data, error } = useApi<{ group: GroupDetail }>(`/groups/${id}`);
  const group = data?.group;
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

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
            <h2 className="heading">{group.name}</h2>
            <p className="muted">
              {t('groups.playerCount', { count: group.players.length })} ·{' '}
              {currencySymbol(group.currency)} {t(`currency.${group.currency}`)} ·{' '}
              {t('groups.freeGamesLeft', { count: group.freeGamesLeft })}
            </p>
          </header>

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
                  <span className="grow">{p.displayName}</span>
                  {p.isMe ? (
                    <span className="badge">{t('groups.you')}</span>
                  ) : (
                    !p.claimed && <span className="muted small">{t('groups.guest')}</span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
      <Footer />
    </main>
  );
}
