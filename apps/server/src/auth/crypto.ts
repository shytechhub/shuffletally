import crypto from 'node:crypto';

export const sha256 = (value: string) => crypto.createHash('sha256').update(value).digest('hex');

export const hmac = (key: string, value: string) =>
  crypto.createHmac('sha256', key).update(value).digest('hex');

export const randomToken = () => crypto.randomBytes(32).toString('base64url');

export const randomCode = () => crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}
