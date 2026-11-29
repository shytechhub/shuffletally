import { Router } from 'express';
import { and, desc, eq, gt, gte, isNull } from 'drizzle-orm';
import { db } from '../db/client';
import { otpCodes, users } from '../db/schema';
import { config } from '../config';
import { randomCode, safeEqual, sha256 } from './crypto';
import { hashPhone, normalizePhone } from './phone';
import { sendCode } from './sms';
import { createSession, destroySession, requireUser, type SessionUser } from './session';

export const authRouter = Router();

const publicUser = (u: SessionUser) => ({
  id: u.id,
  displayName: u.displayName,
  locale: u.locale,
  needsName: !u.displayName,
});

/** Step 1: phone number (+ 18+ confirmation) → send a 6-digit code. */
authRouter.post('/start', async (req, res) => {
  const { countryCode, phone, ageConfirmed } = req.body ?? {};
  if (ageConfirmed !== true) return res.status(400).json({ error: 'age_required' });
  const e164 = normalizePhone(countryCode, phone);
  if (!e164) return res.status(400).json({ error: 'invalid_phone' });
  const phoneHash = hashPhone(e164);

  const since = new Date(Date.now() - 15 * 60_000);
  const recent = await db
    .select({ id: otpCodes.id })
    .from(otpCodes)
    .where(and(eq(otpCodes.phoneHash, phoneHash), gte(otpCodes.createdAt, since)));
  if (recent.length >= config.maxCodesPer15Min) {
    return res.status(429).json({ error: 'too_many_codes' });
  }

  const code = config.devCode || randomCode();
  const expiresAt = new Date(Date.now() + config.codeMinutes * 60_000);
  await db.insert(otpCodes).values({ phoneHash, codeHash: sha256(code), expiresAt });

  const sent = await sendCode(e164, code);
  if (!sent.ok) return res.status(503).json({ error: 'sms_unavailable' });
  res.json({ ok: true, devMode: sent.devMode });
});

/** Step 2: code → signed in (account is created on first sign-in). */
authRouter.post('/verify', async (req, res) => {
  const { countryCode, phone, code, ageConfirmed } = req.body ?? {};
  if (ageConfirmed !== true) return res.status(400).json({ error: 'age_required' });
  const e164 = normalizePhone(countryCode, phone);
  if (!e164 || !/^\d{6}$/.test(String(code ?? ''))) {
    return res.status(400).json({ error: 'invalid_code' });
  }
  const phoneHash = hashPhone(e164);

  const [otp] = await db
    .select()
    .from(otpCodes)
    .where(
      and(
        eq(otpCodes.phoneHash, phoneHash),
        isNull(otpCodes.consumedAt),
        gt(otpCodes.expiresAt, new Date()),
      ),
    )
    .orderBy(desc(otpCodes.createdAt))
    .limit(1);

  if (!otp || otp.attempts >= config.maxAttemptsPerCode) {
    return res.status(400).json({ error: 'code_expired' });
  }
  if (!safeEqual(otp.codeHash, sha256(String(code)))) {
    await db
      .update(otpCodes)
      .set({ attempts: otp.attempts + 1 })
      .where(eq(otpCodes.id, otp.id));
    return res.status(400).json({ error: 'wrong_code' });
  }
  await db.update(otpCodes).set({ consumedAt: new Date() }).where(eq(otpCodes.id, otp.id));

  let [user] = await db.select().from(users).where(eq(users.phoneHash, phoneHash)).limit(1);
  if (!user) {
    [user] = await db.insert(users).values({ phoneHash, ageConfirmedAt: new Date() }).returning();
  } else if (!user.ageConfirmedAt) {
    [user] = await db
      .update(users)
      .set({ ageConfirmedAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, user.id))
      .returning();
  }

  await createSession(req, res, user.id);
  res.json({ user: publicUser(user) });
});

/** Step 3 (first sign-in only): choose a display name. */
authRouter.post('/name', requireUser, async (req, res) => {
  const name = String(req.body?.displayName ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  if (name.length < 1 || name.length > 30) return res.status(400).json({ error: 'invalid_name' });
  const [user] = await db
    .update(users)
    .set({ displayName: name, updatedAt: new Date() })
    .where(eq(users.id, req.user!.id))
    .returning();
  res.json({ user: publicUser(user) });
});

authRouter.get('/me', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'not_signed_in' });
  res.json({ user: publicUser(req.user) });
});

authRouter.post('/logout', async (req, res) => {
  await destroySession(req, res);
  res.json({ ok: true });
});
