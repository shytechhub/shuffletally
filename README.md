# ShuffleTally – Card Night Scorebook

Score keeping for card nights — 13-card Rummy, 7-card Rummy, Poker, Blackjack, Spades.
**Scorebook only: the app never holds, moves or collects money.**

Start with [`docs/HANDOVER.md`](docs/HANDOVER.md) — the full plan, rules and build stages. Database rules: [`docs/DATABASE.md`](docs/DATABASE.md).

## Layout
```
apps/web          React + Vite + TypeScript (PWA, i18n, theme tokens)
apps/server       Node + Express + TypeScript API, Drizzle ORM (PostgreSQL)
packages/shared   shared types
scripts/          replit-start.sh launcher
docs/             handover + setup notes
```

## Environment
| Var | Needed | Notes |
|---|---|---|
| `DATABASE_URL` | yes | any PostgreSQL (Replit, Neon, Railway…) |
| `PORT` | no | server port, default 3001 |
| `SESSION_SECRET` | before real users | sign-in sessions |
| `PHONE_PEPPER` | before real users | hashes phone numbers — never change once set |
| `AUTH_DEV_CODE` | test deploys only | fixed sign-in code; dev uses `123456` automatically |
| `GITHUB_TOKEN` | Replit only | launcher auto-pull if repo is private |

Never commit secrets. Use Replit Secrets / your host's env settings.

## Run locally
```bash
npm install
export DATABASE_URL=postgres://...     # or put it in .env (not committed)
npm run db:migrate && npm run db:seed
npm run dev                             # web http://localhost:5000, API :3001
```

## Run on Replit
1. Add a PostgreSQL database (sets `DATABASE_URL`).
2. Start the app in the background (keeps the Shell free):
   ```bash
   bash scripts/app.sh start     # also: stop | restart | status | logs
   ```
   It pulls from GitHub, installs, migrates, starts, and restarts on new commits. Only one copy can run at a time.
   (Pressing **Run** also works — logs then show in the Console pane.)
3. First time only: `npm run db:seed` for the demo "Friday Crew" group.
4. **Deploy** builds the web app and serves it from the API server.

## Scripts
`dev` · `build` · `start` · `typecheck` · `db:generate` (after schema changes) · `db:migrate` · `db:seed` · `format`

## Rules that always apply
- No gambling words (bet, wager, stake, cash out, payout, winnings, casino, jackpot, wallet, deposit). Use points / score / settle up (points).
- All UI text lives in `apps/web/src/locales/*.json`.
- Totals are computed from the append-only `events` log — never edit score rows in place.
