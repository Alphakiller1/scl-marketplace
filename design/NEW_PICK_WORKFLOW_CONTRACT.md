# New Pick workflow contract

Status: acceptance target for `/dashboard/picks/new` and its unified Singles / Parlay flow.

## Product posture

- SCL records picks; it does not place bets or process payments.
- The primary action is “Log pick”, “Log picks”, or “Log parlay” — never a wagering or checkout verb.
- Stakes and projected profit are shown only in units. Projected profit is conditional context, not a promise.
- Odds verified describes the recorded price evidence. The result stays pending until grading.

## Desktop composition

- Persistent two-track workspace: market board on the left, pick slip on the right.
- The empty slip remains in the right track so the board never jumps when the first price is selected.
- The slip is sticky within the viewport; the market board owns market exploration.
- A matchup expands inline. Keep the other games and slate filters available.

## Mobile composition

- The market board owns the page until a price is selected.
- A selected price opens the existing bottom pick-slip dock; no empty slip card blocks the board.
- The expanded matchup scrolls with the page. In the sheet, keep totals and the log action visible while the picks scroll.
- Controls used for selection, disclosure, removal, stake shortcuts, and slate navigation are at least 44px high.

## Board hierarchy

1. Slate day and source book together. Show the actual source when Best fills a missing price at the selected book.
2. Search and sports with available matchups.
3. Matchup list.
4. Expand the matchup to reveal market controls, core prices, searchable props and alternate lines.
5. Show the line, source, price, units and optional singles analysis in the slip. Show the recorded timestamp on the receipt.

## Data honesty

- Tapping a selected price again removes it from the slip.
- When part of a batch cannot be logged, those picks stay in the slip with their units and analysis.
- Duplicate matchup rows remain collapsed by event identity.
- Missing prices remain em dashes and cannot be selected.
- Extreme prices stay selectable with a Review mark and source book.
- Logging uses the selected price without a second odds request or a line-change prompt. Show unlogged items ahead of saved receipts.
- No QA action may submit a live pick merely to inspect the workflow.

## Verification matrix

- Audit empty board, expanded matchup, selected line, Singles, Parlay, and mobile slip states.
- Verify 375, 768, 1280, and 1440 in dark and light.
- Require WCAG 2.2 AA, no horizontal overflow, no mobile nested scroll trap, and no control below 44px in the primary flow.
