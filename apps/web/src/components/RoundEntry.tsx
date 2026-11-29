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

        <h3 className="section-title">{t('round.whoDeclared')}</h3>
        <div className="chips wrap">
          {players.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`chip${winner === p.id ? ' on' : ''}`}
              aria-pressed={winner === p.id}
              disabled={dropped.has(p.id)}
              onClick={() => setWinner(p.id)}
            >
              {winner === p.id ? '★ ' : ''}
              {dropped.has(p.id) ? `${t('round.dropped')} · ` : ''}
              {p.displayName}
            </button>
          ))}
        </div>

        {winner && (
          <div className="stack">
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
                      className={`chip small${points[p.id] === String(pr.value) ? ' on' : ''}`}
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
          {t('round.save')}
        </button>
      </div>
    </div>
  );
}
