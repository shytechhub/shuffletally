import { CURRENCIES, currencyForTimeZone, type Currency } from '@shuffletally/shared';

const SYMBOL: Record<Currency, string> = {
  USD: '$',
  INR: '₹',
  GBP: '£',
  EUR: '€',
  CAD: 'C$',
  AUD: 'A$',
  AED: 'AED',
  SGD: 'S$',
  PTS: '',
};

export const currencySymbol = (c: Currency) => SYMBOL[c];

/** Location currency first, then USD/INR, then the rest. */
export function currencyChoices(): { here: Currency; list: Currency[] } {
  const here = currencyForTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
  const order: Currency[] = [here, 'USD', 'INR', ...CURRENCIES];
  return { here, list: [...new Set(order)] };
}
