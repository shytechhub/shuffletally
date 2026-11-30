import { useTranslation } from 'react-i18next';

/** A card like "10♠": rank + suit. `on` = part of the hand; otherwise a kicker (dimmed). */
type Card = [rank: string, suit: '♠' | '♥' | '♦' | '♣', on: boolean];

const HANDS: { key: string; ways: number; oneIn: string; cards: Card[] }[] = [
  {
    key: 'royal',
    ways: 4,
    oneIn: '649,740',
    cards: [
      ['A', '♠', true],
      ['K', '♠', true],
      ['Q', '♠', true],
      ['J', '♠', true],
      ['10', '♠', true],
    ],
  },
  {
    key: 'straightFlush',
    ways: 36,
    oneIn: '72,193',
    cards: [
      ['9', '♥', true],
      ['8', '♥', true],
      ['7', '♥', true],
      ['6', '♥', true],
      ['5', '♥', true],
    ],
  },
  {
    key: 'quads',
    ways: 624,
    oneIn: '4,165',
    cards: [
      ['7', '♣', true],
      ['7', '♦', true],
      ['7', '♥', true],
      ['7', '♠', true],
      ['K', '♦', false],
    ],
  },
  {
    key: 'fullHouse',
    ways: 3744,
    oneIn: '694',
    cards: [
      ['Q', '♠', true],
      ['Q', '♥', true],
      ['Q', '♦', true],
      ['4', '♣', true],
      ['4', '♠', true],
    ],
  },
  {
    key: 'flush',
    ways: 5108,
    oneIn: '509',
    cards: [
      ['A', '♦', true],
      ['J', '♦', true],
      ['8', '♦', true],
      ['6', '♦', true],
      ['2', '♦', true],
    ],
  },
  {
    key: 'straight',
    ways: 10200,
    oneIn: '255',
    cards: [
      ['10', '♣', true],
      ['9', '♦', true],
      ['8', '♠', true],
      ['7', '♥', true],
      ['6', '♣', true],
    ],
  },
  {
    key: 'trips',
    ways: 54912,
    oneIn: '47',
    cards: [
      ['8', '♠', true],
      ['8', '♥', true],
      ['8', '♦', true],
      ['K', '♣', false],
      ['3', '♠', false],
    ],
  },
  {
    key: 'twoPair',
    ways: 123552,
    oneIn: '21',
    cards: [
      ['J', '♥', true],
      ['J', '♣', true],
      ['4', '♦', true],
      ['4', '♠', true],
      ['A', '♥', false],
    ],
  },
  {
    key: 'pair',
    ways: 1098240,
    oneIn: '2.4',
    cards: [
      ['10', '♠', true],
      ['10', '♦', true],
      ['K', '♥', false],
      ['7', '♣', false],
      ['2', '♦', false],
    ],
  },
  {
    key: 'high',
    ways: 1302540,
    oneIn: '2',
    cards: [
      ['A', '♣', true],
      ['Q', '♦', false],
      ['9', '♠', false],
      ['6', '♥', false],
      ['3', '♣', false],
    ],
  },
];

const SUIT_NAME: Record<string, string> = {
  '♠': 'spades',
  '♥': 'hearts',
  '♦': 'diamonds',
  '♣': 'clubs',
};

export function PlayingCard({ card: [rank, suit, on] }: { card: Card }) {
  const red = suit === '♥' || suit === '♦';
  return (
    <span className={`pcard${red ? ' red' : ''}${on ? '' : ' kicker'}`} aria-hidden="true">
      <span className="pcard-rank">{rank}</span>
      <span className="pcard-suit">{suit}</span>
    </span>
  );
}

/** Poker hand rankings cheat sheet: drawn cards, what counts, odds, tie-breaks. */
export function PokerHands() {
  const { t, i18n } = useTranslation();
  const ties = t('rulebook.hands.ties', { returnObjects: true }) as string[];
  const pairs = t('rulebook.hands.pairs', { returnObjects: true }) as string[][];
  return (
    <section className="stack" aria-labelledby="hands-title">
      <h3 id="hands-title" className="heading small-heading">
        {t('rulebook.hands.title')}
      </h3>
      <p className="muted small">{t('rulebook.hands.sub')}</p>
      <p className="legend small muted">
        <span className="pcard mini" aria-hidden="true" /> {t('rulebook.hands.legendCount')}
        <span className="pcard mini kicker" aria-hidden="true" /> {t('rulebook.hands.legendKicker')}
      </p>
      <ol className="hands">
        {HANDS.map((h, i) => (
          <li key={h.key} className="card hand-row">
            <span className="hand-rank" aria-hidden="true">
              {i + 1}
            </span>
            <div className="hand-body">
              <div className="row">
                <strong>{t(`rulebook.hands.names.${h.key}`)}</strong>
                <span className="hand-odds" title={t('rulebook.hands.odds')}>
                  1 in {h.oneIn}
                </span>
              </div>
              <p className="small muted">{t(`rulebook.hands.what.${h.key}`)}</p>
              <div
                className="hand-cards"
                role="img"
                aria-label={h.cards.map(([r, s]) => `${r} of ${SUIT_NAME[s]}`).join(', ')}
              >
                {h.cards.map((c, k) => (
                  <PlayingCard key={k} card={c} />
                ))}
              </div>
              <p className="fine">
                {t('rulebook.hands.ways', { n: h.ways.toLocaleString(i18n.language) })} ·{' '}
                {t('rulebook.hands.odds')}
              </p>
            </div>
          </li>
        ))}
      </ol>

      <h3 className="section-title">{t('rulebook.hands.which')}</h3>
      <div className="card">
        <table className="which">
          <tbody>
            {pairs.map(([a, b, w]) => (
              <tr key={a + b}>
                <td>{a}</td>
                <td className="muted">vs</td>
                <td>{b}</td>
                <td>
                  <strong>→ {w}</strong>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 className="section-title">{t('rulebook.hands.tieTitle')}</h3>
      <ul className="card tips">
        {ties.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
    </section>
  );
}
