import crypto from 'node:crypto';

// No 0/O, 1/I/L — easy to read aloud and type.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** e.g. "Friday Crew" → "FRI-7K2Q" */
export function makeInviteCode(groupName: string): string {
  const prefix = (groupName.toUpperCase().replace(/[^A-Z]/g, '') + 'XXX').slice(0, 3);
  let suffix = '';
  for (let i = 0; i < 4; i++) suffix += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return `${prefix}-${suffix}`;
}

/** Accepts "fri7k2q", "FRI 7K2Q", "fri-7k2q" … → "FRI-7K2Q" (or null). */
export function normalizeInviteCode(input: string): string | null {
  const s = String(input ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  return /^[A-Z]{3}[A-Z0-9]{4}$/.test(s) ? `${s.slice(0, 3)}-${s.slice(3)}` : null;
}
