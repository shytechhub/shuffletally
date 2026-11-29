# ShuffleTally — Database rules

PostgreSQL via Drizzle ORM. The app connects **only** through `DATABASE_URL`.

## How a change reaches every environment
1. Edit `apps/server/src/db/schema.ts`.
2. `npm run db:generate -- --name <what_changed>` → new SQL file in `apps/server/drizzle/`.
3. Test locally on a fresh DB **and** on a DB at the previous version.
4. Commit the schema change and the migration file together.
5. Replit's launcher runs `npm run db:migrate` before every restart; deployments run it before start. Drizzle records applied migrations (`drizzle.__drizzle_migrations`), so each file runs once.

## Rules
- **Additive by default**: new tables, new nullable/defaulted columns, new indexes, relaxing a NOT NULL.
- **Risky changes in two releases**: rename/remove = add new → copy data → switch code → remove old later.
- **Never edit a migration that has run anywhere.** Fix forward with a new one.
- **Seed is idempotent** (`npm run db:seed` only adds the demo group if missing).
- Score history (`events`) is append-only — never UPDATE/DELETE rows; corrections are new events.
- Anything queried, sorted, joined or totalled is a real column; JSONB only for `sessions.rules_snapshot` and `events.payload`.
- Phone numbers are stored only as HMAC hashes (`PHONE_PEPPER`). **Never change `PHONE_PEPPER` once real users exist** — existing sign-ins would stop matching.

## Environments
| | Development (Run / preview) | Production (Publish) |
|---|---|---|
| Database | Replit development DB | separate production DB (Replit or Neon) |
| Reset allowed | yes | **never** |
| Before risky migrations | — | take a backup / snapshot |

Reset development DB (wipes all data):
```bash
psql "$DATABASE_URL" -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE;"
npm run db:migrate && npm run db:seed
```
