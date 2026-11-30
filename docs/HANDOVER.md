# ShuffleTally — Tech Handover Brief

**Read this first before writing any code.** It summarises every planning decision and points to the detailed docs.

ShuffleTally – Card Night Scorebook: a responsive, mobile-first web app (installable to the home screen) for keeping score at card nights. Later wrapped for iOS/Android with Capacitor from the same code. **It is a scorebook only — the app never holds, moves or collects money.**

## 1. Planning docs (claude.ai Project "Let's Play Cards")
| Doc | Covers |
|---|---|
| 00-todo | open items, launch to-dos |
| 01-rules-scoring-settlement | game rules, score entry, settle-up algorithm, base data model |
| 02-groups-players-claims | groups, invites, guests, name claims, unique names |
| 03-currency | per-group currency from device time zone, no conversion |
| 04-privacy-wording | **MUST follow**: banned words, notices, 18+, data rules, checklist |
| 05-stats-history | history, stats, leaderboard, badges, hide-net setting |
| 06-pricing | free games, Night Pass, Group Forever, limits, owner settings |
| 07-admin-tools | group admin + owner admin site |
| 08-name-notifications-backup-onboarding-i18n-games | name, notifications, sync, welcome screen, i18n, games list |
| 09-themes | colour tokens & fonts |
Design canvas: "ShuffleTally – App Screens" (claude.ai artifact). Game-page UI rules: [`UI-PATTERNS.md`](UI-PATTERNS.md).

## 2. Stack
- **Web**: React + Vite + TypeScript, PWA; i18next (all strings in locale files); CSS-variable theme tokens.
- **Server**: Node.js + Express + TypeScript, REST API; live updates via WebSocket (or SSE).
- **DB**: PostgreSQL via Drizzle ORM + SQL migrations; connect **only** through `DATABASE_URL`.
- **Monorepo**: npm workspaces — `apps/web`, `apps/server`, `packages/shared`.
- **Mobile later**: Capacitor wrap of `apps/web`.

## 3. Database decision
- **Plain PostgreSQL**, not a backend platform. Sign-in, live updates and business logic live in our server, so we can change hosts by changing `DATABASE_URL`.
- **Hosting for now**:
  - *Development*: Replit's built-in development database (free).
  - *Shared test site / early users*: **Neon free tier** (free, no card, scales to zero when idle). Replit's production database is billed by usage, so use Neon's `DATABASE_URL` for the deployed test site.
  - Supabase or another Postgres host remains a drop-in option later (database only).
- **JSONB only where it fits**:
  - `sessions.rules_snapshot` — house rules frozen at game start.
  - `events.payload` — game-specific details per score event.
  - Anything queried, sorted, joined or totalled (users, groups, players, game type, status, dates, currency, settle-up point amounts) is a **real column**, never only inside JSONB.
- Score history is an **append-only event log**; totals and nets are computed from it (never edited silently). Edits are new events with who/when/reason.

## 4. Core data (initial)
users, groups, group_members, players, sessions, events — see `docs/REPLIT_SETUP.md`. Later: settlements, passes/purchases, badges, notifications.

## 5. Non-negotiable rules
1. Wording per doc 04 — never: bet, wager, stake, cash out, payout, winnings, casino, jackpot, wallet, deposit. No payment links.
2. Footer/notice "For fun scorekeeping only — no real money handled." on welcome, settle up, share text.
3. i18n from day one; no hard-coded UI strings.
4. Offline-first: local copy on device, sync when online, warn about unsynced rounds.
5. Secrets only in environment/Secrets, never in the repo (repo may be public).
6. Anyone in a group can start any game (incl. Table 2); admins only for delete group, edit finished games, remove members, merge names.
7. History, balances and settle up are never locked behind a paywall.

## 6. Launch games
13-card Rummy, 7-card Rummy, Poker, Blackjack, Spades. Each has its own quick-entry screen asking only for score-affecting numbers.

## 7. Build stages
1. **Basics** — scaffold, phone sign-in (fixed test codes in dev), groups, invites/QR, claims, themes, i18n.
2. **First playable** — Rummy 13/7 scoring, settle up (points), history, offline + sync. → test with a real group.
3. **More games** — Poker, Blackjack, Spades, live viewers, notifications.
4. **Stats & passes** — stats, leaderboard, badges, Night Pass / Group Forever, owner admin site.
5. **Launch prep** — doc 04 checklist, store listings, Capacitor builds.

## 8. Running & deploying
- Replit: `bash scripts/replit-start.sh dev` (auto-pull from GitHub, migrations, restart). See `docs/REPLIT_SETUP.md`.
- Later: web on Vercel/Cloudflare Pages, server + DB on Railway/Render/Neon — only env vars change.
