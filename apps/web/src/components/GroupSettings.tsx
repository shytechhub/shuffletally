import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { GROUP_NAME_MAX, type Currency, type GroupDetail } from '@shuffletally/shared';
import { api, ApiError } from '../lib/api';
import { currencyChoices, currencySymbol } from '../lib/currency';

/** Admin: rename the group / change currency (future games only). */
export function GroupSettings({ group, onSaved }: { group: GroupDetail; onSaved: () => void }) {
  const { t } = useTranslation();
  const { list } = currencyChoices();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(group.name);
  const [currency, setCurrency] = useState<Currency>(group.currency);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = name.trim() !== group.name || currency !== group.currency;

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/groups/${group.id}/settings`, { name, currency });
      setOpen(false);
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'network');
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button className="btn secondary" type="button" onClick={() => setOpen(true)}>
        {t('settings.open')}
      </button>
    );
  }

  return (
    <form className="card form" onSubmit={save}>
      <h3 className="section-title">{t('settings.title')}</h3>
      <label className="field">
        <span>{t('groups.nameLabel')}</span>
        <input
          value={name}
          maxLength={GROUP_NAME_MAX}
          onChange={(e) => setName(e.target.value)}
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
            </option>
          ))}
        </select>
        {currency !== group.currency && <span className="fine">{t('settings.currencyNote')}</span>}
      </label>
      {error && (
        <p className="error" role="alert">
          {t(`errors.${error}`, t('errors.network'))}
        </p>
      )}
      <div className="row">
        <button className="btn link" type="button" onClick={() => setOpen(false)}>
          {t('common.cancel')}
        </button>
        <button className="btn primary" type="submit" disabled={busy || !changed || !name.trim()}>
          {busy ? t('common.wait') : t('settings.save')}
        </button>
      </div>
    </form>
  );
}
