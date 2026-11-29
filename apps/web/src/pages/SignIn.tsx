import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiError, type Me } from '../lib/api';
import { COUNTRIES, defaultCountry, type CountryId } from '../lib/countries';

type Step = 'phone' | 'code';

export function SignIn({ onSignedIn }: { onSignedIn: (me: Me) => void }) {
  const { t } = useTranslation();
  const [step, setStep] = useState<Step>('phone');
  const [country, setCountry] = useState<CountryId>(defaultCountry());
  const [phone, setPhone] = useState('');
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [code, setCode] = useState('');
  const [devMode, setDevMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const countryCode = COUNTRIES.find((c) => c.id === country)!.dial;
  const fail = (err: unknown) => setError(err instanceof ApiError ? err.code : 'network');

  async function sendCode(e?: FormEvent) {
    e?.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await api<{ devMode: boolean }>('/auth/start', {
        countryCode,
        phone,
        ageConfirmed,
      });
      setDevMode(res.devMode);
      setCode('');
      setStep('code');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await api<{ user: Me }>('/auth/verify', {
        countryCode,
        phone,
        code,
        ageConfirmed,
      });
      onSignedIn(res.user);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page">
      <header>
        <h1 className="brand">
          Shuffle<span>Tally</span>
        </h1>
        <p className="tagline">{t('app.tagline')}</p>
      </header>

      {step === 'phone' ? (
        <form className="card form" onSubmit={sendCode}>
          <h2 className="heading">{t('signIn.title')}</h2>
          <p className="muted">{t('signIn.subtitle')}</p>
          <label className="field">
            <span>{t('signIn.phoneLabel')}</span>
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
                autoComplete="tel-national"
                placeholder={t('signIn.phonePlaceholder')}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
              />
            </div>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={ageConfirmed}
              onChange={(e) => setAgeConfirmed(e.target.checked)}
            />
            <span>{t('signIn.ageConfirm')}</span>
          </label>
          {error && (
            <p className="error" role="alert">
              {t(`errors.${error}`, t('errors.network'))}
            </p>
          )}
          <button className="btn primary" type="submit" disabled={busy || !ageConfirmed || !phone}>
            {busy ? t('common.wait') : t('signIn.sendCode')}
          </button>
          <p className="fine">{t('signIn.privacy')}</p>
        </form>
      ) : (
        <form className="card form" onSubmit={verify}>
          <h2 className="heading">{t('signIn.codeTitle')}</h2>
          <p className="muted">{t('signIn.codeSent', { phone: `+${countryCode} ${phone}` })}</p>
          {devMode && <p className="hint">{t('signIn.devHint')}</p>}
          <label className="field">
            <span>{t('signIn.codeLabel')}</span>
            <input
              className="code-input"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              autoFocus
              required
            />
          </label>
          {error && (
            <p className="error" role="alert">
              {t(`errors.${error}`, t('errors.network'))}
            </p>
          )}
          <button className="btn primary" type="submit" disabled={busy || code.length !== 6}>
            {busy ? t('common.wait') : t('signIn.verify')}
          </button>
          <div className="row">
            <button className="btn link" type="button" onClick={() => sendCode()} disabled={busy}>
              {t('signIn.resend')}
            </button>
            <button className="btn link" type="button" onClick={() => setStep('phone')}>
              {t('signIn.changeNumber')}
            </button>
          </div>
        </form>
      )}

      <footer className="footer">{t('legal.noMoney')}</footer>
    </main>
  );
}
