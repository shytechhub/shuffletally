import { eq } from 'drizzle-orm';
import { db, pool } from './client';
import { groups, players, users, groupMembers, normalizeName } from './schema';

const DEMO_INVITE = 'FRI-DEMO';

const existing = await db.select().from(groups).where(eq(groups.inviteCode, DEMO_INVITE));
if (existing.length) {
  console.log('[seed] demo group already exists — skipping');
} else {
  const [sam] = await db.insert(users).values({ displayName: 'Sam' }).returning();
  const [group] = await db
    .insert(groups)
    .values({ name: 'Friday Crew', inviteCode: DEMO_INVITE, currency: 'USD', createdBy: sam.id })
    .returning();
  await db.insert(groupMembers).values({ groupId: group.id, userId: sam.id, role: 'admin' });
  await db.insert(players).values(
    ['Sam', 'Ravi', 'Kiran', 'Priya', 'Anil'].map((name) => ({
      groupId: group.id,
      displayName: name,
      normalizedName: normalizeName(name),
      userId: name === 'Sam' ? sam.id : null,
      claimedAt: name === 'Sam' ? new Date() : null,
    })),
  );
  console.log('[seed] created demo group "Friday Crew" with 5 players');
}
await pool.end();
