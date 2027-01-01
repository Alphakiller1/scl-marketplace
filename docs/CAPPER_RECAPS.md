# Capper social media recaps

Live. Shipped by PR #772; the owners' review round that followed is PR #774.

The authenticated `/dashboard/recaps` route follows Profile in the capper navigation. It reads only the signed-in account through the existing session, profile, play, parlay, and legacy-record query paths. No new database schema, write action, social credentials, or external publishing endpoint is introduced.

## Components

- `RecapStudio`: performance/calendar/pick-log selection, the calendar's day span, timeframe and sport filters, best-performance discovery, visibility toggles, size, editable caption, and preview/export state.
- `recaps.ts` and `recap-positions.ts`: shared stats and scope logic, ET calendar/slate handling, and whole-position mapping.
- `queries/recaps.ts`: private account payload with profile identity and minimized results. Individual selections, package contents, emails, and other users' data are not sent to the client.
- `recap-graphic.ts`: one Canvas renderer for preview, PNG download, capture, and social share preview. Uses the current profile's avatar/logo through Next's same-origin image optimizer. The identity plate matches `CapperAvatar`: a rounded tile that takes the logo's own proportions (capped at 2.4:1) and covers it, so a banner logo is neither letterboxed nor cropped. Missing, rejected, or timed-out logos fall back to the capper's initials on the same hue-seeded tile the site uses.
- `RecapLibrary` / `recap-captures.ts`: immutable PNG and caption snapshots in IndexedDB, keyed by signed-in user ID. Reads go through the `userId` index and deletes verify the same owner before removing a row, so a stale id cannot drop another account's capture on a shared device. Local storage is not a security boundary and not a cross-device archive; download a copy for safekeeping. Removal is undoable from its toast rather than confirmed up front, because a capture can be the only copy of a graphic. Nothing about a capture reaches the server: no route, no row, no migration, no blob store. However many recaps however many cappers save, the only storage that grows is each capper's own browser profile, so saved captures cannot slow the site down - for them or for anyone else.
- `RecapShareDialog`: exact image and editable caption review for Instagram, X/Twitter, and Messages. Caption edits made here flow back to the studio.
- `app-nav-breakpoint.ts`: where the inline workspace nav gives way to the sheet. Recaps makes the capper nav six labels, which no longer fits beside the wordmark at `sm`, so that nav holds the sheet until `lg` while every shorter nav keeps its `sm` behaviour. Measured in Barlow at the real header metrics: six labels need 919px, and 827px once `AppNav` tightens padding and `AppHeader` drops the area badge below `xl` — against the 976px a 1024px viewport offers.

## Performance rules

Yesterday, L7, L14, L30, L60, L90, YTD, All Time, and custom dates are available. Rolling day ranges use completed Eastern Time slate days through yesterday. Year to date includes today. The current month displays its full calendar grid and counts only results through today. All Time includes every settled career result, matching the dashboard's carried legacy baseline. Custom windows can include today's settled picks. Pending and void positions are excluded. W/L/P, net units, ROI, and win percentage use `computeCapperStats`.

Straights use event start with log-date fallback; parlays use their last bound leg and count once. Multi-sport parlays use `CROSS_SPORTS`. Date filters use the same slate functions as the leaderboard. Dated windows and monthly cells cannot allocate undated legacy aggregate totals; they simply exclude them, and only an all-time recap that carries them says so. All-time individual-sport recaps use the same assembled career-sport table as the dashboard, preventing legacy overlap from being counted twice. Best recap compares the eight presets for the chosen sport and respects the configurable minimum sample; it may select negative results if those are the best available.

A calendar covers a month, a rolling span (last 14 days, 4, 6 or 8 weeks) or set dates. Spans end yesterday, the same rule as every other rolling window. **56 days is the ceiling** - at most nine week rows whatever weekday the span starts on, which is the point past which a square cell can no longer hold a date above its net units. A longer custom range keeps its most recent days rather than drawing cells too small to read, and the studio says so before export. The grid walks the range itself, so a span crossing a month boundary numbers each day from its own month. The export filename follows the days covered; only a month-span calendar is named for its month.

A pick log lists the capper's most recent settled positions in the chosen window and sport, newest first. The count is the capper's own, floored at 3 and capped by the format - square holds 8, portrait 12, story 14 - below which rows stop carrying at 1080px wide. A story is the tallest canvas but not the roomiest, because Instagram's reply bar reserves its bottom ~250px. Asking for more than the window holds is not an error: the card lists them all and the studio says so. A play is named by its selection with any prop stat spelled out, so a row never reads "Over 21.5" of nothing; a parlay is one position of record, named by its shape ("3-leg parlay") because its legs would not fit a row. A window with nothing settled draws the table head and says so rather than an empty frame.

The graphic toggles cover sport, net units, W–L–P, and ROI. **The period and the as-of date are not optional** - the owners' rule, so no recap can be stripped of the one thing that dates it. Positive/negative day cells show their signed units and are aggregated from the same filtered rows as the monthly summary. Portrait (1080×1350), square (1080×1080), and story (1080×1920) exports are PNGs. Every export carries the tiled watermark and the historical performance disclaimer in the footer. The headline carries the period, so the graphic draws no separate date-range or pick-count line; the post caption states the exact window. The independent verification line requires a nonempty record made up entirely of SCL-verified positions — a parlay counts as verified only when every leg is. All-time recaps with imported career totals keep that source label. Saved PNGs preserve their original design.

### Design language

The browser and server use the same Canvas2D drawing code. `recap-design.ts` owns the type, grid, avatar, masthead, metrics and trust line. The masthead uses the official SCL trophy from `scl-logo-paths.ts`, shared with the site header. Every format pairs the full brand name with the as-of date above a pink-to-blue rule. A diagonal brand watermark stays visible inside crops.

- **Type and color.** Barlow Condensed carries headlines, Barlow labels and Inter figures. Fit by stepping down through real font sizes. Use the loaded weights and dark OG tokens. The calendar uses opaque day surfaces and a lighter loss red to keep both gains and losses readable.
- **Performance.** The sport and period sit above the headline, with exact dates for custom ranges. One undistorted, bottom-anchored photo frames the capper and a shared plate for Record, Net Units, Win Rate and ROI. The visible fields reflow as columns or a grid. A hidden sport also hides win rate.
- **Pick log.** The positions behind the record, one per row: date, pick, result mark, net units. It draws flat rather than over artwork - a dense table of small type on a stadium photo costs legibility and buys nothing. One type size across the whole table; a pick too wide for its column is cut with an ellipsis rather than fitted down, because rows that each pick their own size read as a mistake. The summary plate carries four columns here (Record, Net Units, Win Rate, ROI), not the calendar's three. The strip states the window's totals while the table lists a slice of it, so the card names its own count above the table and the caption repeats it.
- **Calendar.** Month and year share a line; a span headline is the date range instead, set smaller because a range at the month's size would be fitted down until it no longer read as the headline. A cell is placed by its position in the span, never by its day number - numbers repeat across a month boundary, and indexing on them stacked the second month on the first and left the rest of the grid empty. A wide identity moves below the month. Each day occupies one of seven columns across four to six weeks. Reserve space for Record, Net Units and ROI before dividing the remaining height into rows. A color key appears only when the last week has room.
- **Leaderboard rank.** A capper publishing where they stand. The place is a **dial**: a ring filled to the share of the field finishing at or below the capper, so #1 of 43 closes it and #20 of 240 visibly does not. The arc is not ornament - it is the rank and the pool, both already printed, drawn to scale, and it fills in the brand ramp. The place sits inside the ring with the pool under it ("OF 112 RANKED"), the category above, the board window below, and the share spelled out ("TOP 7% OF THE FIELD") so the arc and the words cannot disagree. That share is **rounded up** - 6.25% prints as 7% - and is withheld entirely below a pool of `RANK_CARD_MIN_POOL_FOR_SHARE`, because "top 50% of six" is noise dressed as evidence. Three things always appear together, because a rank without them is a boast rather than a fact - the place, the pool, and the settled sample. Every figure in the summary plate comes from that one board row, never from the recap’s own period: a 30-day rank beside a career record would claim a career rank by juxtaposition. Any other standing the capper holds is listed under **Also top 20**, each in its own cell, which shows the full set of honest claims instead of one cherry.
- **Identity.** Show the current profile handle once, even after a rename. Match the logo aspect up to 2.4:1 with constant plate area and a shared baseline. Missing images fall back to initials and a hue derived from the capper name.
- **Footer.** Keep the claim and URL together above the disclaimer. Use a drawn check for verified results, neutral wording for incomplete verification and the source label for imported career totals. Capture files already saved by users keep their original pixels.

Generate the full set of synthetic examples locally from the repository root. This command writes 33 PNGs to `tmp/recap-samples/` by default. An optional directory argument overrides the destination.

```sh
npx tsx --tsconfig scripts/tsconfig.scripts.json scripts/render-recap-sample.mts
```

### The post caption

The caption is three blocks separated by blank lines: the facts (title, window, sport, and whichever of record / units / ROI are switched on), the pitch, then the link.

- The pitch is fixed owner copy: _Track your picks, build your record, get discovered, and find cappers with verified results - all with Sports Cappers Leaderboard._
- The link carries the recap's own window, e.g. `/cappers/<handle>?window=30d`. Before this the caption linked to the bare profile, which opens on the capper's best-qualifying scope - so a reader following a 30-day recap could land on an all-time page and see different numbers. `RECAP_PERIOD_WINDOW` maps each recap period onto a `ProfilePerfWindow`; custom, monthly, quarterly, last-year and calendar recaps have no equivalent profile scope and link bare. On the first day of a month, quarter or year, that period reports the one that just ended (`resolveRecapPeriod`).
- `/cappers/<handle>` reads `?window=` as `EvidenceBrief`'s opening scope, ignoring anything unrecognised.
- The share thumbnail matches. `generateMetadata` passes the window to `buildCapperHandleMetadata`, which points `og:image` at `/api/og/capper/<handle>?window=<key>`; the OG card then reports that scope's record, units, ROI and cumulative-units sparkline, labelled with the scope so it cannot be mistaken for all-time. Both halves come from the same key, so the sparkline always ends on the units the card's metric row reports. The canonical URL stays unscoped - the scopes are one page with a different opening tab.

## Rank cards

A rank card is earned, not offered. The kind is disabled in the studio until a
capper holds at least one publishable standing, and the panel says what is
missing rather than leaving a dead button.

A standing is publishable when both hold:

| Gate   | Value            | Why                                                |
| ------ | ---------------- | -------------------------------------------------- |
| Place  | Top 20           | `RANK_CARD_TOP_N` in `src/lib/rank-card.ts`.       |
| Sample | 10 settled picks | `RANK_CARD_MIN_PICKS`. Owner decision, 2026-12-29. |

Categories are **units, ROI and win rate** — three of the board's own sorts.
Both the cross-sport board and a single sport count, and every board window
is claimable. The card always names the window and the sport, so "#7 of 112 ·
ROI · NBA · Past 30 Days" is self-qualifying.

Two things follow from the sample floor being deliberately low. The board
itself defaults to `minPicks: 0`, which would let two settled picks produce
"#1 in ROI", so the floor exists at all; and at 10 a win-rate rank can rest on
ten results, so **the card prints the settled count beside the rank** and the
caption repeats it. Raising the floor is a one-line change to
`RANK_CARD_MIN_PICKS`.

Ranks are read through the board's own `sortLeaderboard` and
`isLeaderboardEligible`, not re-derived. A card that disagreed with the board
would be a false claim however flattering, and a visitor can always go and
check. The expensive half of a board read is fetching the profiles, which
depends on the window and sport but not the sort — so each board is loaded
once and sorted three ways, and the sport list is bounded to sports where the
capper already clears the floor.

A saved placement can lapse: the board moves between opening the studio and
exporting. Both the renderer and the caption fall back to the capper's best
current standing rather than drawing a claim that is no longer true.

## Social publishing behavior

Download and manual posting are supported. Instagram and Messages use browser/device file sharing where available, which attaches the PNG itself; the user chooses the target app. Every path that can only carry text — the X intent composer and the SMS fallback — saves the PNG to the user's downloads first, so "attach the graphic" is always true when it is said. Device sharing and clipboard support vary by browser. The UI does not claim a post was published.

Automatic/direct account posting is deliberately not connected: no OAuth accounts, platform permissions, or publishing backend were supplied. No messages or posts were sent while developing this feature. A future direct-publishing integration must preserve per-account authorization and show an explicit post review.

## Local verification

`/qa/capper-recaps` renders the real components with synthetic data for development-only UI checks, without a database connection or auth bypass. Production always returns 404 for this fixture. The actual dashboard route retains the normal capper auth/policy gate. Do not seed or migrate production to test this feature.

Focused tests: `npx tsx --test src/lib/recaps.test.ts src/lib/recap-graphic.test.ts src/lib/recap-export-settings.test.ts src/lib/recap-artwork-coverage.test.ts`. All of these run under `npm test`. Repository quality checks: typecheck, lint, formatting, and build.

Browser QA is `npm run qa:recaps` against a running `npm run dev`. It drives the fixture through both templates at all three sizes, the sport filter, best-recap discovery, caption/toggle parity, saved-capture persistence across a reload, every share dialog, remove-then-undo, the invalid custom range, and a 375px overflow check. Playwright is **not** a dependency of this repo — the `shot-*.mjs` scripts assume a global install — so this is a manual gate rather than a CI one, and the automated layout coverage in `recap-graphic.test.ts` is what runs on every push.
