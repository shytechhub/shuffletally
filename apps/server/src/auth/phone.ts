import { config } from '../config';
import { hmac } from './crypto';

/**
 * Normalises to E.164 (+<country><number>). Accepts the country code and the
 * local number separately, with any spaces, dashes or brackets.
 */
export function normalizePhone(countryCode: string, number: string): string | null {
  const cc = String(countryCode ?? '').replace(/\D/g, '');
  let local = String(number ?? '').replace(/\D/g, '');
  if (!cc || !local) return null;
  local = local.replace(/^0+/, ''); // drop trunk prefix like 0 in India/UK
  if (local.startsWith(cc) && local.length > 10) local = local.slice(cc.length);
  const e164 = `+${cc}${local}`;
  return /^\+\d{8,15}$/.test(e164) ? e164 : null;
}

/** Phone numbers are never stored in plain text — only this hash. */
export const hashPhone = (e164: string) => hmac(config.phonePepper, e164);

/** For display in logs only: +1 ••• ••• 4417 */
export const maskPhone = (e164: string) => `${e164.slice(0, 3)} ••• ${e164.slice(-4)}`;
