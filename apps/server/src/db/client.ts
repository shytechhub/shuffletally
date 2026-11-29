import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from './schema';

const url = process.env.DATABASE_URL;
if (!url) {
  console.warn('[db] DATABASE_URL is not set — database features are disabled.');
}

export const pool = new pg.Pool({
  connectionString: url,
  max: 5,
  ssl: url && /sslmode=require|neon\.tech/.test(url) ? { rejectUnauthorized: false } : undefined,
});

export const db = drizzle(pool, { schema });

export async function dbHealthy(): Promise<boolean> {
  if (!url) return false;
  try {
    await pool.query('select 1');
    return true;
  } catch (err) {
    console.error('[db] health check failed:', (err as Error).message);
    return false;
  }
}
