import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  GROUP_NAME_MAX,
  type AccentColor,
  type Currency,
  type GroupDetail,
  type GroupTheme,
  type TableColor,
} from '@shuffletally/shared';
import { api, ApiError } from '../lib/api';
import { ColorPicker } from './ColorPicker';
import { currencyChoices, currencySymbol } from '../lib/currency';

/** Admin: rename the group, change currency (future games only) and pick the group's colours. */
export function GroupSettings({
  group,
  onSaved,
  onPreview,
  openKey = 0,
}: {
  openKey?: number;
  group: GroupDetail;
  onSaved: () => void;
  /** Show colours live while choosing; null = back to the saved ones. */
  onPreview: (theme: GroupTheme | null) => void;
}) {
  const { t } = useTranslation();
  const { list } = currencyChoices();
  const [open, setOpen] = useState(false);
  // The ⚙ next to the page title bumps openKey: open this section.
  useEffect(() => {
    if (openKey) setOpen(true);
  }, [openKey]);
  const [name, setName] = useState(group.name);
  const [currency, setCurrency] = useState<Currency>(group.currency);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tableColor, setTable] = useState<TableColor>(group.tableColor);
  const [accent, setAccent] = useState<AccentColor>(group.accent);
  const changed =
    name.trim() !== group.name ||
    currency !== group.currency ||
    tableColor !== group.tableColor ||
    accent !== group.accent;
  const pickTable = (c: TableColor) => {
    setTable(c);
    onPreview({ tableColor: c, accent });
  };
  const pickAccent = (c: AccentColor) => {
    setAccent(c);
    onPreview({ tableColor, accent: c });
  };
  const close = () => {
    onPreview(null);
    setTable(group.tableColor);
    setAccent(group.accent);
    setOpen(false);
  };

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/groups/${group.id}/settings`, { name, currency, tableColor, accent });
      setOpen(false);
      onPreview(null);
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'network');
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button
        id="group-settings"
        className="btn secondary"
        type="button"
        onClick={() => setOpen(true)}
      >
        {t('settings.open')}
      </button>
    );
  }

  return (
    <form id="group-settings" className="card form" onSubmit={save}>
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
      <ColorPicker
        theme={{ tableColor, accent }}
        onChange={(th) => {
          if (th.tableColor !== tableColor) pickTable(th.tableColor);
          else pickAccent(th.accent);
        }}
      />
      <span className="fine">{t('settings.colorsNote')}</span>
      {error && (
        <p className="error" role="alert">
          {t(`errors.${error}`, t('errors.network'))}
        </p>
      )}
      <div className="row">
        <button className="btn link" type="button" onClick={close}>
          {t('common.cancel')}
        </button>
        <button className="btn primary" type="submit" disabled={busy || !changed || !name.trim()}>
          {busy ? t('common.wait') : t('settings.save')}
        </button>
      </div>
    </form>
  );
}
