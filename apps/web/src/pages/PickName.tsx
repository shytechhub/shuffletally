import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiError, type Me } from '../lib/api';

export function PickName({ onDone }: { onDone: (me: Me) => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ user: Me }>('/auth/name', { displayName: name });
      onDone(res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'network');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page">
      <form className="card form" onSubmit={save}>
        <h2 className="heading">{t('name.title')}</h2>
        <p className="muted">{t('name.subtitle')}</p>
        <label className="field">
          <span>{t('name.label')}</span>
          <input
            value={name}
            maxLength={30}
            autoComplete="nickname"
            onChange={(e) => setName(e.target.value)}
            autoFocus
            required
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {t(`errors.${error}`, t('errors.network'))}
          </p>
        )}
        <button className="btn primary" type="submit" disabled={busy || !name.trim()}>
          {busy ? t('common.wait') : t('name.save')}
        </button>
      </form>
      <footer className="footer">{t('legal.noMoney')}</footer>
    </main>
  );
}
