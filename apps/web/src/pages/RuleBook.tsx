import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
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
  const location = useLocation();
  /** Where the user came from (kept while switching game tabs); home if opened directly. */
  const from = (location.state as { from?: string } | null)?.from ?? '/';
  const { game } = useParams() as { game?: GameType };
  const current: GameType = game && GAME_TYPES.includes(game) ? game : 'poker';
  const sections = t(`rulebook.games.${current}.sections`, { returnObjects: true }) as Section[];

  return (
    <main className="page">
      <TopBar me={me} onSignOut={onSignOut} back={from} />
      <h2 className="heading">{t('rulebook.title')}</h2>
      <p className="muted small">{t('rulebook.intro')}</p>

      <nav className="chips wrap" aria-label={t('rulebook.title')}>
        {GAME_TYPES.map((g) => (
          <Link
            key={g}
            to={`/rules/${g}`}
            replace
            state={{ from }}
            className={`chip${g === current ? ' on' : ''}`}
            aria-current={g === current ? 'page' : undefined}
          >
            {GAME_SUITS[g]} {t(`games.${g}`)}
          </Link>
        ))}
      </nav>

      <FlipCard
        key={current}
        game={current}
        title={t(`rulebook.games.${current}.title`)}
        back={
          <>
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
          </>
        }
      />
      <Footer game={current} />
    </main>
  );
}

/**
 * Front: the game's picture guide. Back: the full written rules.
 * The flip turns the card to its edge, swaps sides, then turns it back — so each side keeps
 * its own height. People who prefer less motion get an instant swap.
 */
/** Games that have a picture guide (public/rules/<game>.webp). */
const PICTURES = new Set(['rummy13', 'rummy7', 'poker', 'blackjack', 'spades']);

function FlipCard({ game, title, back }: { game: string; title: string; back: React.ReactNode }) {
  const { t } = useTranslation();
  const [side, setSide] = useState<'picture' | 'rules'>('picture');
  const [phase, setPhase] = useState<'idle' | 'out' | 'in'>('idle');
  const ref = useRef<HTMLDivElement>(null);
  const reduce =
    typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    if (phase !== 'out') return;
    const id = setTimeout(() => {
      setSide((x) => (x === 'picture' ? 'rules' : 'picture'));
      setPhase('in');
    }, 180);
    return () => clearTimeout(id);
  }, [phase]);
  useEffect(() => {
    if (phase !== 'in') return;
    const id = setTimeout(() => setPhase('idle'), 200);
    ref.current?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
    return () => clearTimeout(id);
  }, [phase, reduce]);

  function flip() {
    if (reduce) setSide((x) => (x === 'picture' ? 'rules' : 'picture'));
    else if (phase === 'idle') setPhase('out');
  }

  if (!PICTURES.has(game))
    return (
      <section className="stack" ref={ref}>
        <h3 className="heading small-heading">{title}</h3>
        {back}
      </section>
    );

  const toggle = (
    <button
      className="btn secondary flip-btn"
      type="button"
      onClick={flip}
      aria-controls="flip-face"
    >
      ↻ {side === 'picture' ? t('rulebook.flipToRules') : t('rulebook.flipToPicture')}
    </button>
  );

  return (
    <section className="stack" ref={ref}>
      <div className="row">
        <h3 className="heading small-heading">{title}</h3>
      </div>
      <div className="segmented" role="tablist" aria-label={title}>
        {(['picture', 'rules'] as const).map((x) => (
          <button
            key={x}
            type="button"
            role="tab"
            aria-selected={side === x}
            className={side === x ? 'on' : ''}
            onClick={() => side !== x && flip()}
          >
            {t(`rulebook.side_${x}`)}
          </button>
        ))}
      </div>
      <div id="flip-face" className={`flip-face ${phase}`} role="tabpanel">
        {side === 'picture' ? (
          <figure className="rule-picture">
            <img
              src={`/rules/${game}.webp`}
              srcSet={`/rules/${game}-sm.webp 683w, /rules/${game}.webp 1024w`}
              sizes="(max-width: 700px) 100vw, 640px"
              width={1024}
              height={1536}
              alt={t('rulebook.pictureAlt', { game: title })}
              onClick={flip}
            />
          </figure>
        ) : (
          <div className="stack">{back}</div>
        )}
      </div>
      {toggle}
    </section>
  );
}
