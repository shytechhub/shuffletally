# ShuffleTally — UI patterns (game pages)

Agreed with Sam while tuning Rummy (Nov 2026). **Every game page follows these.** Colours/fonts: project doc 09-themes.

## Game page order
1. Header: game · variant, group · table, sync status ("✓ All rounds saved" / "Offline — N changes saved on this phone").
2. **Live bar**: `● LIVE · started 7:12 PM` + running clock (paused time excluded). Paused: `PAUSED`, clock frozen. Finished: `Played 2h 10m · started …`.
3. **Live game:** the action card first — "<Round/Hand> N in progress" with in-play quick taps (e.g. drops), and the main action as an **outlined gold button with a drawn ＋ in a gold circle** ("＋ Add scores for round N"). Then the row `Undo last … · Pause game · End game`.
4. **The Tally** (`THE TALLY · after N rounds`; finished: `FINAL TALLY`) — player cards, big total, ± amount in up/down colours.
5. Rounds/hands table.
6. Finished: Final Tally → **Settle up (points)** (ticks + Share result) → table.

## Buttons & colour
- **Solid gold only for final/commit actions** (Save round, Start game, Resume). Main in-game action = outlined gold. Secondary = link-style text.
- Destructive actions (End game, Undo) open a **ConfirmDialog** that states exactly what will happen (what is removed, new totals, settle-up preview) and, for End, offers **Pause instead**.
- Penalties/negatives use the **down (coral)** colour. Drop = dashed 1px outline, Middle drop = solid 1px outline; same chip background as others (no tint). Never distinguish by colour alone.
- Chosen preset in sheets: outline, not fill.

## Entry sheets
- Numbered steps with a real heading ("① Who won this round?", "② Points for everyone else"), help line under each.
- Big tiles for the key choice (winner), gold outline; chosen = filled + "★ Winner".
- Commit button text says what's missing ("Pick the winner first", "Enter points for everyone").
- Anything recorded during play (drops) is prefilled and locked accordingly.

## Always
- Pause/resume, undo (as a logged void event), offline outbox, idempotent events.
- Wording rules (doc 04): no gambling words; "Settle up (points)"; no-money footer on every page.
- All text in locale files.

## Selected chips (players, options)
- Selected = **accent outline (1.5px) + faint accent tint (14%)**, normal text colour. Never a solid fill.
- Seat numbers sit in a small filled accent circle inside the chip.
- Solid accent stays reserved for commit buttons (Start game, Save hand).
