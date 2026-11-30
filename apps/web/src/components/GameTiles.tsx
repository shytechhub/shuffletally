import { useTranslation } from 'react-i18next';
import { GAME_TYPES, type GameType } from '@shuffletally/shared';
import { GameIcon } from './GameIcon';

export function GameTiles({ onPick }: { onPick: (game: GameType) => void }) {
  const { t } = useTranslation();
  return (
    <div className="tiles">
      {GAME_TYPES.map((game) => {
        return (
          <button key={game} type="button" className="tile" onClick={() => onPick(game)}>
            <GameIcon game={game} size={56} />
            {t(`games.${game}`)}
          </button>
        );
      })}
    </div>
  );
}
