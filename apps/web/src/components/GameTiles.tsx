import { useTranslation } from 'react-i18next';
import { GAME_TYPES, type AccentColor, type GameType } from '@shuffletally/shared';
import { GameIcon } from './GameIcon';

export function GameTiles({
  onPick,
  accents = {},
}: {
  onPick: (game: GameType) => void;
  /** Per-game accent colour (group page). */
  accents?: Partial<Record<GameType, AccentColor>>;
}) {
  const { t } = useTranslation();
  return (
    <div className="tiles">
      {GAME_TYPES.map((game) => {
        return (
          <button
            key={game}
            type="button"
            className="tile"
            data-accent={accents[game]}
            onClick={() => onPick(game)}
          >
            <GameIcon game={game} size={56} />
            {t(`games.${game}`)}
          </button>
        );
      })}
    </div>
  );
}
