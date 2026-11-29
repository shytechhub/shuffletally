import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

interface Props {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  /** Optional middle action, e.g. "Pause instead". */
  extra?: { label: string; onClick: () => void };
}

/** In-app confirmation (bottom sheet) that explains what will happen before it happens. */
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  danger,
  onConfirm,
  onCancel,
  extra,
}: Props) {
  const { t } = useTranslation();
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => cancelRef.current?.focus(), []);

  return (
    <div
      className="sheet-backdrop"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-title"
      onClick={onCancel}
    >
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <h2 id="confirm-title" className="heading">
          {title}
        </h2>
        <div className="confirm-body">{children}</div>
        <button
          className={`btn ${danger ? 'danger-fill' : 'primary'}`}
          type="button"
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
        {extra && (
          <button className="btn secondary" type="button" onClick={extra.onClick}>
            {extra.label}
          </button>
        )}
        <button ref={cancelRef} className="btn link" type="button" onClick={onCancel}>
          {t('common.cancel')}
        </button>
      </div>
    </div>
  );
}
