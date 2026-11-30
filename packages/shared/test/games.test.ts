import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ENGINES,
  poker,
  blackjack,
  spades,
  scoreHand,
  rummy21,
  bridge,
  bridgeScore,
  chicagoDeal,
  type AnyEvent,
} from '../src/index';

let n = 0;
const ev = (type: string, payload: Record<string, unknown>): AnyEvent => ({
  id: `e${++n}`,
  type,
  payload,
});
const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
const P = ['a', 'b', 'c', 'd'];

test('registry has every game', () => {
  assert.deepEqual(Object.keys(ENGINES).sort(), [
    'blackjack',
    'bridge',
    'poker',
    'rummy13',
    'rummy21',
    'rummy7',
    'spades',
  ]);
});

test('poker: buy-ins, rebuy, cash-out, nets sum to 0', () => {
  const r = poker.sanitize({ buyIn: 2000 }, 'cash', P)!;
  const s = poker.compute(r, P, [
    ev('buyin', { playerId: 'b', amount: 2000 }), // b rebuys
    ev('cashout', { playerId: 'a', amount: 5500 }),
    ev('cashout', { playerId: 'b', amount: 0 }),
    ev('cashout', { playerId: 'c', amount: 3000 }),
    ev('cashout', { playerId: 'd', amount: 1500 }),
    ev('end', {}),
  ]);
  assert.equal(s.allCashedOut, true);
  assert.equal(s.bankDiff, 0);
  assert.deepEqual(s.nets, { a: 3500, b: -4000, c: 1000, d: -500 });
  assert.equal(s.winnerId, 'a');
  assert.equal(poker.canEnd!(r, P, s), null);
});

test('poker: miscount is shared equally; can not end before everyone cashes out', () => {
  const r = poker.defaults('cash');
  const half = poker.compute(r, P, [ev('cashout', { playerId: 'a', amount: 2000 })]);
  assert.equal(poker.canEnd!(r, P, half), 'cashout_missing');
  const s = poker.compute(r, P, [
    ev('cashout', { playerId: 'a', amount: 3000 }),
    ev('cashout', { playerId: 'b', amount: 2000 }),
    ev('cashout', { playerId: 'c', amount: 2000 }),
    ev('cashout', { playerId: 'd', amount: 1004 }), // 8004 counted vs 8000 in
  ]);
  assert.equal(s.bankDiff, 4);
  assert.equal(sum(s.nets), 0);
  assert.deepEqual(s.nets, { a: 999, b: -1, c: -1, d: -997 });
});

test('poker: rebuy after cash-out puts the player back in', () => {
  const r = poker.defaults('cash');
  const s = poker.compute(
    r,
    ['a', 'b'],
    [ev('cashout', { playerId: 'a', amount: 0 }), ev('buyin', { playerId: 'a', amount: 2000 })],
  );
  assert.equal(s.cashOut.a, null);
  assert.equal(s.boughtIn.a, 4000);
  assert.equal(
    poker.validate(r, ['a', 'b'], s, 'buyin', { playerId: 'x', amount: 1 }),
    'invalid_player',
  );
});

test('blackjack: outcomes vs the bank, 3:2 and 6:5', () => {
  const ids = ['bank', 'p1', 'p2', 'p3'];
  const r = blackjack.sanitize({ bankPlayerId: 'bank', bet: 1000 }, 'bank', ids)!;
  const hand = ev('hand', {
    results: {
      p1: { bet: 1000, outcome: 'blackjack' }, // +1500
      p2: { bet: 1000, outcome: 'doubleLose' }, // -2000
      p3: { bet: 1000, outcome: 'surrender' }, // -500
    },
  });
  const s = blackjack.compute(r, ids, [hand, ev('end', {})]);
  assert.deepEqual(s.nets, { bank: 1000, p1: 1500, p2: -2000, p3: -500 });
  assert.equal(sum(s.nets), 0);
  const r65 = { ...r, blackjackPays: '6:5' as const };
  assert.equal(blackjack.compute(r65, ids, [hand]).nets.p1, 1200);
  assert.equal(
    blackjack.validate(r, ids, s, 'hand', { results: { p1: { bet: 1000, outcome: 'win' } } }),
    'game_finished',
  );
  const live = blackjack.compute(r, ids, []);
  assert.equal(
    blackjack.validate(r, ids, live, 'hand', { results: { p1: { bet: 1000, outcome: 'win' } } }),
    'missing_result',
  );
  assert.equal(
    blackjack.validate(r, ids, live, 'hand', {
      results: {
        p1: { bet: 0, outcome: 'out' },
        p2: { bet: 0, outcome: 'out' },
        p3: { bet: 0, outcome: 'out' },
      },
    }),
    'missing_result',
  );
  assert.equal(blackjack.sanitize({ bankPlayerId: 'zz' }, 'bank', ids), null);
});

test('spades: bids, overtricks/bags, nil, set', () => {
  const r = spades.defaults('partners');
  // made 4 with 6 → 40 + 2 bags = 42, bags 2
  assert.deepEqual(scoreHand(r, ['a', 'c'], { a: 3, c: 1 }, { a: 4, c: 2 }), {
    points: 42,
    bags: 2,
  });
  // set: bid 5 took 4 → -50
  assert.deepEqual(scoreHand(r, ['a', 'c'], { a: 3, c: 2 }, { a: 2, c: 2 }), {
    points: -50,
    bags: 0,
  });
  // nil made + partner bid 4 took 4 → 100 + 40
  assert.deepEqual(scoreHand(r, ['a', 'c'], { a: 0, c: 4 }, { a: 0, c: 4 }), {
    points: 140,
    bags: 0,
  });
  // nil failed (took 2) + partner 3/3 → -100 + 2 (bags) + 30
  assert.deepEqual(scoreHand(r, ['a', 'c'], { a: 0, c: 3 }, { a: 2, c: 3 }), {
    points: -68,
    bags: 2,
  });
});

test('spades: bag penalty, game to target, settle by point difference', () => {
  const r = { ...spades.defaults('partners'), target: 100, bagLimit: 3, pointValue: 10 };
  // teams: A = a,c ; B = b,d
  const h1 = ev('hand', { bids: { a: 2, b: 3, c: 2, d: 3 }, tricks: { a: 4, b: 2, c: 2, d: 5 } }); // A: bid4 took6 → 42 (2 bags); B: bid6 took7 → 61 (1 bag)
  const h2 = ev('hand', { bids: { a: 3, b: 2, c: 3, d: 2 }, tricks: { a: 5, b: 1, c: 3, d: 4 } }); // A: bid6 took8 → 62, bags 4 → -100 (bags 1) ; B: bid4 took5 → 41 bags2
  let s = spades.compute(r, P, [h1]);
  assert.deepEqual(s.score, { A: 42, B: 61 });
  assert.equal(s.finished, false);
  s = spades.compute(r, P, [h1, h2]);
  assert.deepEqual(s.bags, { A: 1, B: 2 });
  assert.deepEqual(s.score, { A: 4, B: 102 });
  assert.equal(s.finished, true);
  assert.equal(s.winningTeam, 'B');
  assert.deepEqual(s.nets, { a: -490, b: 490, c: -490, d: 490 });
  assert.equal(
    spades.validate(r, P, spades.compute(r, P, []), 'hand', {
      bids: { a: 1, b: 1, c: 1, d: 1 },
      tricks: { a: 1, b: 1, c: 1, d: 1 },
    }),
    'tricks_must_total_13',
  );
});

test('void and pause do not affect scores in any engine', () => {
  const r = poker.defaults('cash');
  const b = ev('buyin', { playerId: 'a', amount: 2000 });
  const s = poker.compute(
    r,
    ['a', 'b'],
    [b, ev('pause', {}), ev('void', { eventId: b.id }), ev('resume', {})],
  );
  assert.equal(s.boughtIn.a, 2000);
});

test('poker: rebuys off still allows sitting back down after cashing out', () => {
  const r = { ...poker.defaults('cash'), allowRebuy: false };
  const P2 = ['a', 'b'];
  const fresh = poker.compute(r, P2, []);
  assert.equal(
    poker.validate(r, P2, fresh, 'buyin', { playerId: 'a', amount: 2000 }),
    'rebuy_not_allowed',
  );
  const left = poker.compute(r, P2, [ev('cashout', { playerId: 'a', amount: 500 })]);
  assert.equal(poker.validate(r, P2, left, 'buyin', { playerId: 'a', amount: 2000 }), null);
});

test('poker: cashing out, coming back and cashing out again keeps both cash-outs', () => {
  const r = poker.defaults('cash'); // buy-in 2000
  const s = poker.compute(
    r,
    ['a', 'b'],
    [
      ev('cashout', { playerId: 'a', amount: 3500 }),
      ev('buyin', { playerId: 'a', amount: 2000 }),
      ev('cashout', { playerId: 'a', amount: 0 }),
      ev('cashout', { playerId: 'b', amount: 2500 }),
    ],
  );
  assert.equal(s.cashOut.a, 3500); // 3500 + 0
  assert.equal(s.boughtIn.a, 4000);
  assert.equal(s.bankDiff, 0); // 6000 out vs 6000 in
  assert.equal(s.nets.a, -500);
  assert.equal(s.nets.b, 500);
});

test('poker house rules: rebuy limit, recount before ending', () => {
  const r = { ...poker.defaults('cash'), maxRebuys: 1, miscount: 'recount' as const };
  const P2 = ['a', 'b'];
  const one = poker.compute(r, P2, [ev('buyin', { playerId: 'a', amount: 2000 })]);
  assert.equal(poker.validate(r, P2, one, 'buyin', { playerId: 'a', amount: 2000 }), 'rebuy_limit');
  assert.equal(poker.validate(r, P2, one, 'buyin', { playerId: 'b', amount: 2000 }), null);
  const off = poker.compute(r, P2, [
    ev('cashout', { playerId: 'a', amount: 1000 }),
    ev('cashout', { playerId: 'b', amount: 2000 }),
  ]);
  assert.equal(poker.canEnd!(r, P2, off), 'count_off');
  assert.equal(poker.canEnd!({ ...r, miscount: 'split' }, P2, off), null);
  assert.equal(poker.sanitize({ rebuyUntil: '25:00' }, 'cash', P2), null);
  assert.equal(
    poker.sanitize({ rebuyUntil: '23:30', notes: 'No string bets' }, 'cash', P2)?.notes,
    'No string bets',
  );
});

test('poker style: defaults to holdem, keeps a known style, rejects others', () => {
  assert.equal(poker.sanitize({}, 'cash', ['a', 'b'])?.style, 'holdem');
  assert.equal(poker.sanitize({ style: 'omaha' }, 'cash', ['a', 'b'])?.style, 'omaha');
  assert.equal(poker.sanitize({ style: 'strip' }, 'cash', ['a', 'b'])?.style, 'holdem');
});

test('21-card rummy: penalties to the winner, value points from everyone still in', () => {
  const r = rummy21.defaults('points'); // pointValue 10, drop 30
  const P = ['a', 'b', 'c', 'd'];
  const round = {
    winnerId: 'a',
    points: { b: 40, c: 30, d: 120 },
    dropped: ['c'],
    bonus: { b: 100 }, // b holds a marriage: collects 100 from a and d (c dropped)
  };
  const fresh = rummy21.compute(r, P, []);
  assert.equal(rummy21.validate(r, P, fresh, 'round', round), null);
  const s = rummy21.compute(r, P, [ev('round', round)]);
  assert.deepEqual(s.totals, { a: 0, b: 40, c: 30, d: 120 });
  // a: +190 pts from losers, -100 to b  -> +90 pts -> 900
  // b: -40, +200 bonus -> +160 -> 1600; c: -30 -> -300; d: -120, -100 -> -220 -> -2200
  assert.deepEqual(s.nets, { a: 900, b: 1600, c: -300, d: -2200 });
  assert.equal(
    Object.values(s.nets).reduce((x, y) => x + y, 0),
    0,
  );
  assert.equal(
    rummy21.validate(r, P, fresh, 'round', { ...round, bonus: { c: 50 } }),
    'invalid_player',
  );
  assert.equal(
    rummy21.validate(r, P, fresh, 'round', { ...round, points: { b: 500, c: 30, d: 1 } }),
    'invalid_points',
  );
});

test('bridge scores match standard (duplicate) tables', () => {
  const c = (level: number, strain: 'C' | 'D' | 'H' | 'S' | 'NT', doubled: 0 | 1 | 2 = 0) => ({
    level,
    strain,
    doubled,
  });
  assert.equal(bridgeScore(c(2, 'H'), 8, false), 110); // 2H made: 60 + 50 part-score
  assert.equal(bridgeScore(c(4, 'S'), 10, false), 420); // game not vul
  assert.equal(bridgeScore(c(4, 'S'), 11, true), 650); // game vul +1
  assert.equal(bridgeScore(c(3, 'NT'), 9, false), 400);
  assert.equal(bridgeScore(c(1, 'NT'), 7, false), 90);
  assert.equal(bridgeScore(c(5, 'C'), 11, true), 600);
  assert.equal(bridgeScore(c(6, 'NT'), 12, false), 990); // small slam
  assert.equal(bridgeScore(c(7, 'S'), 13, true), 2210); // grand slam vul
  assert.equal(bridgeScore(c(2, 'H', 1), 8, false), 470); // 2HX made = game
  assert.equal(bridgeScore(c(1, 'S', 1), 8, true), 360); // 1SX +1 vul
  assert.equal(bridgeScore(c(4, 'H'), 8, true), -200); // down 2 vul
  assert.equal(bridgeScore(c(4, 'H', 1), 7, false), -500); // 4HX down 3 not vul
  assert.equal(bridgeScore(c(4, 'H', 1), 6, false), -800); // down 4 not vul
  assert.equal(bridgeScore(c(3, 'NT', 1), 7, true), -500); // down 2 vul doubled
  assert.equal(bridgeScore(c(3, 'NT', 2), 7, true), -1000); // redoubled
});

test('bridge: Chicago vulnerability, dealer rotation, team money', () => {
  const P = ['n', 'e', 's', 'w'];
  assert.deepEqual(chicagoDeal(1, P), {
    number: 1,
    dealer: 'n',
    vulnerable: { A: false, B: false },
  });
  assert.deepEqual(chicagoDeal(2, P).vulnerable, { A: false, B: true }); // dealer e (EW)
  assert.deepEqual(chicagoDeal(3, P).vulnerable, { A: true, B: false }); // dealer s (NS)
  assert.deepEqual(chicagoDeal(4, P).vulnerable, { A: true, B: true });
  assert.equal(chicagoDeal(5, P).dealer, 'n');
  const r = bridge.defaults('chicago');
  const s = bridge.compute(r, P, [
    ev('hand', { declarer: 'n', level: 4, strain: 'S', doubled: 0, tricks: 10 }), // NS +420 (deal 1 not vul)
    ev('hand', { declarer: 'e', level: 3, strain: 'NT', doubled: 0, tricks: 8 }), // EW vul down 1: NS +100
    ev('hand', { passed: true }),
  ]);
  assert.deepEqual(s.score, { A: 520, B: 0 });
  assert.equal(s.next.number, 4);
  assert.deepEqual(s.nets, { n: 260, s: 260, e: -260, w: -260 });
  assert.equal(
    bridge.validate(r, P, s, 'hand', { declarer: 'n', level: 8, strain: 'S', tricks: 9 }),
    'invalid_contract',
  );
});
