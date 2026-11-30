import { useTranslation } from 'react-i18next';
import {
  ACCENT_COLORS,
  TABLE_COLORS,
  type AccentColor,
  type GroupTheme,
  type TableColor,
} from '@shuffletally/shared';

/** Swatch colours for the pickers (dark-mode values; see tokens.css). */
export const TABLE_SWATCH: Record<TableColor, string> = {
  felt: '#163a2d',
  midnight: '#172a42',
  burgundy: '#3a1a22',
  charcoal: '#212429',
};
export const ACCENT_SWATCH: Record<AccentColor, string> = {
  gold: '#f2c14e',
  ruby: '#ff7a8a',
  sapphire: '#6ea8ff',
  emerald: '#4fd99a',
  amethyst: '#c39bff',
  silver: '#d5dce3',
};

/** Table colour + accent pickers. Used in group settings and on game setup. */
export function ColorPicker({
  theme,
  onChange,
  compact,
}: {
  theme: GroupTheme;
  onChange: (theme: GroupTheme) => void;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className={`color-picker${compact ? ' compact' : ''}`}>
      <fieldset className="field swatches">
        <legend>{t('settings.tableColor')}</legend>
        <div className="swatch-row">
          {TABLE_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              className={`swatch table${theme.tableColor === c ? ' on' : ''}`}
              style={{ background: TABLE_SWATCH[c] }}
              aria-pressed={theme.tableColor === c}
              onClick={() => onChange({ ...theme, tableColor: c })}
            >
              <span>{t(`colors.${c}`)}</span>
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="field swatches">
        <legend>{t('settings.accent')}</legend>
        <div className="swatch-row">
          {ACCENT_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              className={`swatch dot${theme.accent === c ? ' on' : ''}`}
              aria-pressed={theme.accent === c}
              aria-label={t(`colors.${c}`)}
              title={t(`colors.${c}`)}
              onClick={() => onChange({ ...theme, accent: c })}
            >
              <span className="dot-fill" style={{ background: ACCENT_SWATCH[c] }} />
            </button>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
