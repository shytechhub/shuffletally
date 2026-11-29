# ShuffleTally — Replit Setup Spec (Stage 0 scaffold)

> **Status: done.** The scaffold was built and tested by Claude and is in this repo. Replit only *runs* the app (see README). Kept for reference.

ShuffleTally – Card Night Scorebook: a responsive, mobile-first web app (later wrapped for iOS/Android with Capacitor) for keeping score at card nights (13-card Rummy, 7-card Rummy, Poker, Blackjack, Spades).
**It is a SCOREBOOK ONLY — no real money, no payments, no betting.**

Do only what this file asks. No extra features.

## 1. Monorepo layout (npm workspaces)
```
/apps/web         React + Vite + TypeScript (mobile-first, PWA-ready)
/apps/server      Node.js + Express + TypeScript (REST API)
/packages/shared  shared TypeScript types
/docs             keep this file; add nothing else
```

## 2. Database
- Create a Replit **PostgreSQL** database. Use ONLY the standard `DATABASE_URL` env var.
- Do **not** use Replit DB or any Replit-specific storage — the app must move to Railway/Render later unchanged.
- Drizzle ORM, SQL migrations in `/apps/server/drizzle`.
- Initial tables (UUID primary keys, `created_at` / `updated_at` timestamps):

| Table | Columns |
|---|---|
| users | id, phone_hash UNIQUE, display_name, locale |
| groups | id, name, invite_code UNIQUE, currency CHAR(3) default 'USD', created_by → users, free_games_left INT default 5, plan TEXT default 'free' |
| group_members | group_id, user_id, role ('admin' \| 'member'), joined_at — PK(group_id, user_id) |
| players | id, group_id, display_name, normalized_name, phone_hash NULL, user_id NULL, claimed_at NULL — UNIQUE(group_id, normalized_name) |
| sessions | id, group_id, game_type, table_label default 'Table 1', currency CHAR(3), rules_snapshot JSONB, status default 'live', started_by → users, scorekeeper_user_id → users, started_at, ended_at |
| events | id, session_id, device_id, user_id NULL, type, payload JSONB, created_at — append-only score log |

- Seed script: one demo group "Friday Crew" with 5 guest players (Sam, Ravi, Kiran, Priya, Anil).

## 3. Server
- Express on `PORT` (default 3001).
- `GET /api/health` → `{ ok: true, db: true }` (must actually query the DB).
- In production, serve the built web app from the same server.
- CORS only for the web dev origin.

## 4. Web app
- Vite dev server proxies `/api` to the server.
- **i18n from day one** with i18next: all UI text in `/apps/web/src/locales/en.json`; no hard-coded strings in components.
- Theme tokens as CSS variables in `/apps/web/src/styles/tokens.css`; follow `prefers-color-scheme` (dark default).

| Token | Dark | Light |
|---|---|---|
| bg | #0E2A20 | #F6F3EA |
| surface | #163A2D | #FFFFFF |
| raised | #24533F | #E7E1D0 |
| border | #2C5443 | #DDD6C3 |
| accent | #F2C14E | #B8860B |
| on-accent | #1B1A14 | #FFFFFF |
| text | #F4F1E8 | #14231C |
| muted | #B9C7BE | #4F5E55 |
| up | #6FE3A0 | #1E8A55 |
| down | #FF8A6B | #C2452D |

- Fonts: Space Grotesk (headings, numbers), Inter (body).
- One placeholder **Welcome** page: "ShuffleTally" title, "Which game are you scoring tonight?" with 5 game tiles (no functionality yet), footer "For fun scorekeeping only — no real money handled.", and show the `/api/health` result.
- PWA manifest: name "ShuffleTally", theme color #0E2A20.

## 5. Scripts (root package.json)
`dev` (web + server together), `build`, `start`, `db:generate`, `db:migrate`, `db:seed`.
Configure `.replit` so **Run** = `bash scripts/replit-start.sh dev` and **Deploy** run = `bash scripts/replit-start.sh start` (the script already exists — do not replace it). Add `.replit-state/` and `.restart` to `.gitignore`.

## 6. Hygiene
- `.env.example` with DATABASE_URL, PORT, SESSION_SECRET (no real values).
- `.gitignore`: node_modules, dist, .env.
- **Never commit secrets** — use Replit Secrets. (The GitHub repo may be public.)
- ESLint + Prettier, sensible defaults.
- README.md: how to run locally and on Replit, env vars needed.

## 7. Wording rules (everywhere)
Never use: bet, wager, stake, cash out, payout, winnings, casino, jackpot, wallet, deposit.
Use: points, score, "settle up (points)".

## 8. Finish
Run migrations + seed, start the app, confirm `/api/health` returns `db: true`, then commit:
`chore: initial ShuffleTally scaffold (web, server, db)`
