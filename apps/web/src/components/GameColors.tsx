import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useTranslation } from 'react-i18next';
import type { GroupTheme } from '@shuffletally/shared';
import { ColorPicker, ACCENT_SWATCH, TABLE_SWATCH } from './ColorPicker';

/** "Table colours" on game setup: collapsed summary, tap to change. */
export function GameColors({
  theme,
  onChange,
  groupId,
  game,
  openKey = 0,
}: {
  openKey?: number;
  theme: GroupTheme;
  onChange: (t: GroupTheme) => void;
  groupId: string;
  game: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  // The ⚙ next to the page title bumps openKey: open this section.
  useEffect(() => {
    if (openKey) setOpen(true);
  }, [openKey]);
  const [saved, setSaved] = useState<'saving' | 'saved' | 'error' | null>(null);
  /** Saved straight away for this game type in this group — no need to start a game. */
  async function pick(next: GroupTheme) {
    onChange(next);
    setSaved('saving');
    try {
      await api(`/groups/${groupId}/game-theme`, { gameType: game, theme: next });
      setSaved('saved');
    } catch {
      setSaved('error');
    }
  }
  return (
    <div id="game-colors" className="card game-colors">
      <button
        type="button"
        className="card-toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className="grow">
          <span className="name-line">
            <strong>{t('newGame.colors')}</strong>
          </span>
          <span className="small muted">
            {t(`colors.${theme.tableColor}`)} · {t(`colors.${theme.accent}`)}
          </span>
        </span>
        <span className="mini-swatch" style={{ background: TABLE_SWATCH[theme.tableColor] }}>
          <span style={{ background: ACCENT_SWATCH[theme.accent] }} />
        </span>
        <span className={`chev${open ? ' open' : ''}`} aria-hidden="true">
          ⌄
        </span>
      </button>
      {open && (
        <>
          <ColorPicker theme={theme} onChange={pick} compact />
          <p className={saved === 'error' ? 'error small' : 'fine'} role="status">
            {saved === 'saving'
              ? t('newGame.colorsSaving')
              : saved === 'saved'
                ? t('newGame.colorsSaved')
                : saved === 'error'
                  ? t('errors.network')
                  : t('newGame.colorsHelp')}
          </p>
        </>
      )}
    </div>
  );
}
