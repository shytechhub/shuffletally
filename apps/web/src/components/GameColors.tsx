import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { GroupTheme } from '@shuffletally/shared';
import { ColorPicker, ACCENT_SWATCH, TABLE_SWATCH } from './ColorPicker';

/** "Table colours" on game setup: collapsed summary, tap to change. */
export function GameColors({
  theme,
  onChange,
}: {
  theme: GroupTheme;
  onChange: (t: GroupTheme) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <div className="card game-colors">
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
          <ColorPicker theme={theme} onChange={onChange} compact />
          <p className="fine">{t('newGame.colorsHelp')}</p>
        </>
      )}
    </div>
  );
}
