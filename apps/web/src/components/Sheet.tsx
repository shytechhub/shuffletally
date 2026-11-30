import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/** Bottom sheet used for score entry (same look as the Rummy round entry). */
export function Sheet({
  title,
  onCancel,
  closeLabel,
  children,
}: {
  title: string;
  /** Label for the top-right button (default "Cancel"). */
  closeLabel?: string;
  onCancel: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <div className="sheet">
        <div className="row">
          <h2 className="heading">{title}</h2>
          <button className="btn link" type="button" onClick={onCancel}>
            {closeLabel ?? t('common.cancel')}
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** The outlined gold "＋ in a circle" action button (docs/UI-PATTERNS.md). */
export function AddButton({
  label,
  onClick,
  disabled,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button className="btn outline" type="button" onClick={onClick} disabled={disabled}>
      <svg className="plus-circle" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="12" />
        <path d="M12 7v10M7 12h10" />
      </svg>
      {label}
    </button>
  );
}
