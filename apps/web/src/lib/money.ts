import type { Currency } from '@shuffletally/shared';

/** Minor units per major unit (PTS = plain points). */
export const minorPerMajor = (c: Currency) => (c === 'PTS' ? 1 : 100);

export const toMinor = (major: string | number, c: Currency) =>
  Math.round(Number(major) * minorPerMajor(c));

export const toMajor = (minor: number, c: Currency) => minor / minorPerMajor(c);

/** 1250 USD → "$12.50", 1250 INR → "₹12.50", 7 PTS → "7 pts". */
export function formatAmount(minor: number, c: Currency, locale = navigator.language) {
  if (c === 'PTS') return `${minor.toLocaleString(locale)} pts`;
  const major = toMajor(minor, c);
  return new Intl.NumberFormat(c === 'INR' ? 'en-IN' : locale, {
    style: 'currency',
    currency: c,
    minimumFractionDigits: Number.isInteger(major) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(major);
}

export const signed = (minor: number, c: Currency) =>
  `${minor > 0 ? '+' : minor < 0 ? '−' : ''}${formatAmount(Math.abs(minor), c)}`;
