const isProd = process.env.NODE_ENV === 'production';

function secret(name: string, devDefault: string): string {
  const value = process.env[name];
  if (value) return value;
  if (isProd)
    console.warn(`[config] ${name} is not set — using an insecure default. Set it in Secrets.`);
  return devDefault;
}

/**
 * Sign-in codes: until a real SMS provider is added, a fixed code is used.
 * - Development: on by default (code 123456).
 * - Production: only if AUTH_DEV_CODE is set explicitly (e.g. for a private test deploy).
 */
const devCode = process.env.AUTH_DEV_CODE ?? (isProd ? '' : '123456');

export const config = {
  isProd,
  port: Number(process.env.PORT ?? 3001),
  sessionSecret: secret('SESSION_SECRET', 'dev-session-secret-change-me'),
  /** Used to hash phone numbers. Never change it once real users exist — hashes would no longer match. */
  phonePepper: secret('PHONE_PEPPER', 'dev-phone-pepper-change-me'),
  devCode: /^\d{6}$/.test(devCode) ? devCode : '',
  sessionDays: 90,
  codeMinutes: 10,
  maxCodesPer15Min: 5,
  maxAttemptsPerCode: 5,
  /** Free groups a person can create (doc 06: 1 per phone, ever). Owner-configurable. */
  freeGroupsPerUser: Number(process.env.FREE_GROUPS_PER_USER ?? 1),
  /** Free games for a new group (doc 06). Owner-configurable. */
  freeGamesPerGroup: Number(process.env.FREE_GAMES_PER_GROUP ?? 5),
  /** Players per group (doc 06): free / Night Pass 15, Group Forever 30. Guests count. */
  memberLimitFree: Number(process.env.MEMBER_LIMIT_FREE ?? 15),
  memberLimitForever: Number(process.env.MEMBER_LIMIT_FOREVER ?? 30),
} as const;
