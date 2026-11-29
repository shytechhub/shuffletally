import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { PLAYER_NAME_MAX } from '@shuffletally/shared';
import { api, ApiError } from '../lib/api';
import { COUNTRIES, defaultCountry, type CountryId } from '../lib/countries';

/** Admin form: add a player name, optionally with their phone number for automatic claiming. */
export function AddPlayer({ groupId, onAdded }: { groupId: string; onAdded: () => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [country, setCountry] = useState<CountryId>(defaultCountry());
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<string | null>(null);

  async function add(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuggestion(null);
    try {
      const countryCode = COUNTRIES.find((c) => c.id === country)!.dial;
      await api(`/groups/${groupId}/players`, {
        displayName: name,
        ...(phone.trim() ? { countryCode, phone } : {}),
      });
      setName('');
      setPhone('');
      onAdded();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'network');
      if (err instanceof ApiError && typeof err.data.suggestion === 'string') {
        setSuggestion(err.data.suggestion);
      }
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button className="btn secondary" type="button" onClick={() => setOpen(true)}>
        + {t('players.add')}
      </button>
    );
  }

  return (
    <form className="card form" onSubmit={add}>
      <h3 className="section-title">{t('players.add')}</h3>
      <label className="field">
        <span>{t('players.name')}</span>
        <input
          value={name}
          maxLength={PLAYER_NAME_MAX}
          onChange={(e) => setName(e.target.value)}
          autoFocus
          required
        />
      </label>
      <label className="field">
        <span>{t('players.phoneOptional')}</span>
        <div className="phone-row">
          <select
            aria-label={t('signIn.country')}
            value={country}
            onChange={(e) => setCountry(e.target.value as CountryId)}
          >
            {COUNTRIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.flag} +{c.dial}
              </option>
            ))}
          </select>
          <input
            type="tel"
            inputMode="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </div>
        <span className="fine">{t('players.phoneHelp')}</span>
      </label>
      {error && (
        <p className="error" role="alert">
          {t(`errors.${error}`, t('errors.network'))}
        </p>
      )}
      {suggestion && (
        <button
          className="btn link"
          type="button"
          onClick={() => {
            setName(suggestion);
            setSuggestion(null);
            setError(null);
          }}
        >
          {t('join.useSuggestion', { name: suggestion })}
        </button>
      )}
      <div className="row">
        <button className="btn link" type="button" onClick={() => setOpen(false)}>
          {t('common.cancel')}
        </button>
        <button className="btn primary" type="submit" disabled={busy || !name.trim()}>
          {busy ? t('common.wait') : t('players.addButton')}
        </button>
      </div>
    </form>
  );
}
