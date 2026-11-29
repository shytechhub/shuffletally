import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRummy,
  defaultRules,
  sanitizeRules,
  validateRound,
  type GameEvent,
} from '../src/rummy';
import { settleUp } from '../src/settle';

const P = ['sam', 'ravi', 'kiran', 'priya'];
let n = 0;
const round = (winnerId: string, points: Record<string, number>): GameEvent => ({
  id: `e${++n}`,
  type: 'round',
  payload: { winnerId, points },
});
const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

test('points rummy: losers give penalty × point value to the round winner', () => {
  const rules = { ...defaultRules('rummy13', 'points'), pointValue: 10 };
  const events = [
    round('sam', { ravi: 20, kiran: 40, priya: 80 }),
    round('ravi', { sam: 12, kiran: 20, priya: 5 }),
    { id: 'x', type: 'end', payload: {} } as GameEvent,
  ];
  const s = computeRummy(rules, P, events);
  assert.equal(s.finished, true);
  assert.deepEqual(s.totals, { sam: 12, ravi: 20, kiran: 60, priya: 85 });
  // sam: +140 −12 = 128 pts → 1280; ravi: −20 +37 = 17 → 170; kiran −60 → −600; priya −85 → −850
  assert.deepEqual(s.nets, { sam: 1280, ravi: 170, kiran: -600, priya: -850 });
  assert.equal(sum(s.nets), 0);
  assert.equal(s.winnerId, 'sam');
});

test('void removes a round; validateRound checks inputs', () => {
  const rules = defaultRules('rummy13', 'points');
  const r1 = round('sam', { ravi: 20, kiran: 40, priya: 80 });
  const s = computeRummy(rules, P, [r1, { id: 'v', type: 'void', payload: { eventId: r1.id } }]);
  assert.equal(s.rounds.length, 0);
  assert.equal(
    validateRound(rules, P, s, { winnerId: 'sam', points: { ravi: 81, kiran: 0, priya: 0 } }),
    'invalid_points',
  );
  assert.equal(validateRound(rules, P, s, { winnerId: 'zed', points: {} }), 'invalid_winner');
  assert.equal(
    validateRound(rules, P, s, { winnerId: 'sam', points: { ravi: 20, kiran: 0, priya: 0 } }),
    null,
  );
});

test('pool 101: elimination, rejoin at top score + 1, last player takes the pot', () => {
  const rules = { ...defaultRules('rummy13', 'pool'), poolLimit: 101, entry: 1000 };
  const ev: GameEvent[] = [
    round('sam', { ravi: 80, kiran: 40, priya: 20 }),
    round('sam', { ravi: 30, kiran: 20, priya: 20 }), // ravi 110 → out
  ];
  let s = computeRummy(rules, P, ev);
  assert.deepEqual(s.out, ['ravi']);
  assert.equal(s.rejoinScore, 61); // top active = kiran 60 → 61
  ev.push({ id: 'rj', type: 'rejoin', payload: { playerId: 'ravi' } });
  s = computeRummy(rules, P, ev);
  assert.equal(s.totals.ravi, 61);
  assert.equal(s.entries.ravi, 2);
  ev.push(round('sam', { ravi: 80, kiran: 80, priya: 80 })); // all three out
  s = computeRummy(rules, P, ev);
  assert.equal(s.finished, true);
  assert.equal(s.winnerId, 'sam');
  assert.equal(s.pot, 5 * 1000);
  assert.deepEqual(s.nets, { sam: 4000, ravi: -2000, kiran: -1000, priya: -1000 });
  assert.equal(sum(s.nets), 0);
});

test('pool: no rejoin once fewer than 3 players are in', () => {
  const rules = { ...defaultRules('rummy7', 'pool'), poolLimit: 101 };
  const three = ['a', 'b', 'c'];
  const s = computeRummy(rules, three, [
    round('a', { b: 40, c: 40 }),
    round('a', { b: 40, c: 40 }),
    round('a', { b: 40, c: 10 }),
  ]);
  assert.deepEqual(s.out, ['b']);
  assert.equal(s.rejoinScore, null);
});

test('pool ended early: pot shared by players still in (remainder to first)', () => {
  const rules = { ...defaultRules('rummy13', 'pool'), entry: 1001 };
  const s = computeRummy(
    rules,
    ['a', 'b', 'c'],
    [round('a', { b: 10, c: 10 }), { id: 'end', type: 'end', payload: {} }],
  );
  assert.equal(s.pot, 3003);
  assert.deepEqual(s.nets, { a: 0, b: 0, c: 0 });
  assert.equal(s.winnerId, null);
});

test('deals: game finishes after the set number of deals', () => {
  const rules = { ...defaultRules('rummy13', 'deals'), deals: 2, pointValue: 5 };
  const s = computeRummy(
    rules,
    ['a', 'b'],
    [round('a', { b: 30 }), round('b', { a: 10 }), round('a', { b: 50 })],
  );
  assert.equal(s.finished, true);
  assert.equal(s.rounds.length, 2); // third deal ignored
  assert.deepEqual(s.nets, { a: 100, b: -100 });
});

test('settle up: fewest transfers, sums back to zero', () => {
  const t = settleUp({ a: 5000, b: 1000, c: -3500, d: -2500 });
  assert.deepEqual(t, [
    { from: 'c', to: 'a', amount: 3500 },
    { from: 'd', to: 'a', amount: 1500 },
    { from: 'd', to: 'b', amount: 1000 },
  ]);
  assert.ok(t.length <= 3);
  assert.deepEqual(settleUp({ a: 0, b: 0 }), []);
  assert.throws(() => settleUp({ a: 1, b: 0 }));
});

test('sanitizeRules rejects bad values and wrong variants', () => {
  assert.equal(sanitizeRules({}, 'rummy7', 'deals'), null);
  assert.equal(sanitizeRules({ drop: -1 }, 'rummy13', 'points'), null);
  assert.equal(sanitizeRules({ drop: '25' }, 'rummy13', 'points')?.drop, 25);
  assert.equal(sanitizeRules(undefined, 'rummy13', 'pool')?.poolLimit, 201);
});
