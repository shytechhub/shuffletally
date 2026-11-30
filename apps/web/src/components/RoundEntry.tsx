import { useState } from 'react';
import type { Draft } from '../lib/draft';
import { useTranslation } from 'react-i18next';
import type { GamePlayer, RummyRules } from '@shuffletally/shared';

interface Props {
  rules: RummyRules;
  roundNumber: number;
  players: GamePlayer[]; // players in this round (pool: still in)
  onSave: (winnerId: string, points: Record<string, number>) => void;
  onCancel: () => void;
  /** Drops already recorded during the round — prefilled, and those players can't be the winner. */
  draft?: Draft;
}

/** Bottom sheet: tap the winner, then Drop / Middle / Full or a number for everyone else. */
export function RoundEntry({ rules, roundNumber, players, onSave, onCancel, draft = {} }: Props) {
  const { t } = useTranslation();
  const [winner, setWinner] = useState<string | null>(null);
  const [points, setPoints] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(draft).map(([pid, kind]) => [pid, String(rules[kind])])),
  );
  const dropped = new Set(Object.keys(draft));
  const others = players.filter((p) => p.id !== winner);
  const presets = [
    { key: 'drop', value: rules.drop },
    { key: 'middleDrop', value: rules.middleDrop },
    { key: 'fullCount', value: rules.fullCount },
  ];
  const valid =
    winner !== null &&
    others.every((p) => {
      const v = points[p.id];
      if (v === undefined || v === '') return false;
      const n = Number(v);
      return Number.isInteger(n) && n >= 0 && n <= rules.fullCount;
    });

  function save() {
    if (!winner || !valid) return;
    onSave(winner, Object.fromEntries(others.map((p) => [p.id, Number(points[p.id])])));
  }

  return (
    <div
      className="sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t('round.title', { n: roundNumber })}
    >
      <div className="sheet">
        <div className="row">
          <h2 className="heading">{t('round.title', { n: roundNumber })}</h2>
          <button className="btn link" type="button" onClick={onCancel}>
            {t('common.cancel')}
          </button>
        </div>

        <div className="step">
          <h3 className="step-title">
            <span className="step-no">1</span>
            {t('round.step1')}
          </h3>
          <p className="muted small">{t('round.step1Help')}</p>
        </div>
        <div className="winner-grid" role="radiogroup" aria-label={t('round.step1')}>
          {players
            .filter((p) => !dropped.has(p.id))
            .map((p) => (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={winner === p.id}
                className={`winner-pick${winner === p.id ? ' on' : ''}`}
                onClick={() => setWinner(p.id)}
              >
                <span className="name">{p.displayName}</span>
                {winner === p.id && <span className="tag">★ {t('round.winner')}</span>}
              </button>
            ))}
        </div>
        {dropped.size > 0 && (
          <p className="fine">
            {t('round.droppedList', {
              list: players
                .filter((p) => dropped.has(p.id))
                .map((p) => `${p.displayName} (${rules[draft[p.id]]})`)
                .join(', '),
            })}
          </p>
        )}

        {winner && (
          <div className="stack">
            <h3 className="step-title">
              <span className="step-no">2</span>
              {t('round.step2')}
            </h3>
            {others.map((p) => (
              <div key={p.id} className="score-row">
                <div className="row">
                  <strong>{p.displayName}</strong>
                  <input
                    className="num big"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={rules.fullCount}
                    aria-label={t('round.pointsFor', { name: p.displayName })}
                    value={points[p.id] ?? ''}
                    onChange={(e) => setPoints((s) => ({ ...s, [p.id]: e.target.value }))}
                  />
                </div>
                <div className="presets">
                  {presets.map((pr) => (
                    <button
                      key={pr.key}
                      type="button"
                      className={`chip small${points[p.id] === String(pr.value) ? (pr.key === 'drop' ? ' dropped kind-drop' : pr.key === 'middleDrop' ? ' dropped kind-mid' : ' on') : ''}`}
                      onClick={() => setPoints((s) => ({ ...s, [p.id]: String(pr.value) }))}
                    >
                      {t(`round.${pr.key}`)} {pr.value}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <p className="fine">{t('round.help', { max: rules.fullCount })}</p>
          </div>
        )}

        <button className="btn primary" type="button" disabled={!valid} onClick={save}>
          {!winner ? t('round.pickWinnerFirst') : valid ? t('round.save') : t('round.fillPoints')}
        </button>
      </div>
    </div>
  );
}
