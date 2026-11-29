import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { GROUP_NAME_MAX, type Currency } from '@shuffletally/shared';
import { api, ApiError, type Me } from '../lib/api';
import { currencyChoices, currencySymbol } from '../lib/currency';
import { TopBar } from '../components/TopBar';
import { Footer } from '../components/Footer';

export function CreateGroup({ me, onSignOut }: { me: Me; onSignOut: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { here, list } = currencyChoices();
  const [name, setName] = useState('');
  const [currency, setCurrency] = useState<Currency>(here);
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ group: { id: string } }>('/groups', { name, currency });
      navigate(`/groups/${res.group.id}`, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'network');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page">
      <TopBar me={me} onSignOut={onSignOut} back="/" />
      <form className="card form" onSubmit={create}>
        <h2 className="heading">{t('groups.createTitle')}</h2>
        <label className="field">
          <span>{t('groups.nameLabel')}</span>
          <input
            value={name}
            maxLength={GROUP_NAME_MAX}
            placeholder={t('groups.namePlaceholder')}
            onChange={(e) => setName(e.target.value)}
            autoFocus
            required
          />
        </label>
        <label className="field">
          <span>{t('groups.currencyLabel')}</span>
          <select value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
            {list.map((c) => (
              <option key={c} value={c}>
                {currencySymbol(c) ? `${currencySymbol(c)} ` : ''}
                {t(`currency.${c}`)}
                {c === here ? ` — ${t('groups.whereYouAre')}` : ''}
              </option>
            ))}
          </select>
          <span className="fine">{t('groups.currencyHelp')}</span>
        </label>
        <div className="notice">
          <p>{t('groups.scorebookNotice')}</p>
          <label className="check">
            <input
              type="checkbox"
              checked={understood}
              onChange={(e) => setUnderstood(e.target.checked)}
            />
            <span>{t('groups.understand')}</span>
          </label>
        </div>
        {error && (
          <p className="error" role="alert">
            {t(`errors.${error}`, t('errors.network'))}
          </p>
        )}
        <button
          className="btn primary"
          type="submit"
          disabled={busy || !name.trim() || !understood}
        >
          {busy ? t('common.wait') : t('groups.createButton')}
        </button>
      </form>
      <Footer />
    </main>
  );
}
