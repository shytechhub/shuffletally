import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { GAME_SUITS, GAME_TYPES, type GameType } from '@shuffletally/shared';
import type { Me } from '../lib/api';
import { TopBar } from '../components/TopBar';
import { Footer } from '../components/Footer';
import { PokerHands } from '../components/PokerHands';

type Section = { h: string; items: string[] };

/** /rules and /rules/:game — short rules for every game, plus how ShuffleTally keeps score. */
export function RuleBook({ me, onSignOut }: { me: Me; onSignOut: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { game } = useParams() as { game?: GameType };
  const current: GameType = game && GAME_TYPES.includes(game) ? game : 'poker';
  const sections = t(`rulebook.games.${current}.sections`, { returnObjects: true }) as Section[];

  return (
    <main className="page">
      <TopBar me={me} onSignOut={onSignOut} back={history.length > 1 ? undefined : '/'} />
      {history.length > 1 && (
        <button className="btn link back-btn" type="button" onClick={() => navigate(-1)}>
          ← {t('common.back')}
        </button>
      )}
      <h2 className="heading">{t('rulebook.title')}</h2>
      <p className="muted small">{t('rulebook.intro')}</p>

      <nav className="chips wrap" aria-label={t('rulebook.title')}>
        {GAME_TYPES.map((g) => (
          <Link
            key={g}
            to={`/rules/${g}`}
            replace
            className={`chip${g === current ? ' on' : ''}`}
            aria-current={g === current ? 'page' : undefined}
          >
            {GAME_SUITS[g]} {t(`games.${g}`)}
          </Link>
        ))}
      </nav>

      <h3 className="heading small-heading">{t(`rulebook.games.${current}.title`)}</h3>
      {current === 'poker' && <PokerHands />}
      {sections.map((s) => (
        <section key={s.h} className="stack tight">
          <h3 className="section-title">{s.h}</h3>
          <ul className="card tips">
            {s.items.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </section>
      ))}
      <Footer game={current} />
    </main>
  );
}
