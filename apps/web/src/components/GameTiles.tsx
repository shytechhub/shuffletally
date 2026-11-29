import { useTranslation } from 'react-i18next';
import { GAME_TYPES, GAME_SUITS, type GameType } from '@shuffletally/shared';

const RED_SUITS = new Set(['♥', '♦']);

export function GameTiles({ onPick }: { onPick: (game: GameType) => void }) {
  const { t } = useTranslation();
  return (
    <div className="tiles">
      {GAME_TYPES.map((game) => {
        const suit = GAME_SUITS[game];
        return (
          <button key={game} type="button" className="tile" onClick={() => onPick(game)}>
            <span className={`suit${RED_SUITS.has(suit) ? ' red' : ''}`} aria-hidden="true">
              {suit}
            </span>
            {t(`games.${game}`)}
          </button>
        );
      })}
    </div>
  );
}
