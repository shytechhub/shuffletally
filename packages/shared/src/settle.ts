/**
 * Settle up: turn net results into the fewest "A → B amount" lines (doc 01).
 * Greedy: biggest debtor settles with biggest creditor until everyone is at zero.
 * At most (players − 1) lines. Amounts are integers in minor units.
 */
export interface Transfer {
  from: string;
  to: string;
  amount: number;
}

export function settleUp(nets: Record<string, number>): Transfer[] {
  const total = Object.values(nets).reduce((a, b) => a + b, 0);
  if (total !== 0) throw new Error(`nets must sum to 0 (got ${total})`);
  const creditors = Object.entries(nets)
    .filter(([, v]) => v > 0)
    .map(([id, v]) => ({ id, v }));
  const debtors = Object.entries(nets)
    .filter(([, v]) => v < 0)
    .map(([id, v]) => ({ id, v: -v }));
  const out: Transfer[] = [];
  const byBiggest = (a: { v: number; id: string }, b: { v: number; id: string }) =>
    b.v - a.v || a.id.localeCompare(b.id);
  while (creditors.length && debtors.length) {
    creditors.sort(byBiggest);
    debtors.sort(byBiggest);
    const c = creditors[0];
    const d = debtors[0];
    const amount = Math.min(c.v, d.v);
    out.push({ from: d.id, to: c.id, amount });
    c.v -= amount;
    d.v -= amount;
    if (!c.v) creditors.shift();
    if (!d.v) debtors.shift();
  }
  return out;
}
