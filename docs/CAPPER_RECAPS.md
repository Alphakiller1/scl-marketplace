# Capper social media recaps

Local implementation on `feat/capper-social-recaps`; nothing published.

The authenticated `/dashboard/recaps` route follows Profile in the capper navigation. It reads only the signed-in account through the existing session, profile, play, parlay, and legacy-record query paths. No new database schema, write action, social credentials, or external publishing endpoint is introduced.

## Components

- `RecapStudio`: performance/monthly selection, timeframe and sport filters, best-performance discovery, visibility toggles, size, editable caption, and preview/export state.
- `recaps.ts` and `recap-positions.ts`: shared stats and scope logic, ET calendar/slate handling, and whole-position mapping.
- `queries/recaps.ts`: private account payload with profile identity and minimized results. Individual selections, package contents, emails, and other users' data are not sent to the client.
- `recap-graphic.ts`: one Canvas renderer for preview, PNG download, capture, and social share preview. Uses the current profile's avatar/logo through Next's same-origin image optimizer. The identity plate matches `CapperAvatar`: a rounded tile that takes the logo's own proportions (capped at 2.4:1) and covers it, so a banner logo is neither letterboxed nor cropped. Missing, rejected, or timed-out logos fall back to the capper's initials on the same hue-seeded tile the site uses.
- `RecapLibrary` / `recap-captures.ts`: immutable PNG and caption snapshots in IndexedDB, keyed by signed-in user ID. Reads go through the `userId` index and deletes verify the same owner before removing a row, so a stale id cannot drop another account's capture on a shared device. Local storage is not a security boundary and not a cross-device archive; download a copy for safekeeping. Removal is undoable from its toast rather than confirmed up front, because a capture can be the only copy of a graphic.
- `RecapShareDialog`: exact image and editable caption review for Instagram, X/Twitter, and Messages. Caption edits made here flow back to the studio.
- `app-nav-breakpoint.ts`: where the inline workspace nav gives way to the sheet. Recaps makes the capper nav six labels, which no longer fits beside the wordmark at `sm`, so that nav holds the sheet until `lg` while every shorter nav keeps its `sm` behaviour. Measured in Barlow at the real header metrics: six labels need 919px, and 827px once `AppNav` tightens padding and `AppHeader` drops the area badge below `xl` — against the 976px a 1024px viewport offers.

## Performance rules

Yesterday, L7, L14, L30, L60, L90, YTD, All Time, and custom dates are available. Rolling day ranges use completed Eastern Time slate days through yesterday. Year to date includes today. The current month displays its full calendar grid and counts only results through today. All Time includes every settled career result, matching the dashboard's carried legacy baseline. Custom windows can include today's settled picks. Pending and void positions are excluded. W/L/P, net units, ROI, and win percentage use `computeCapperStats`.

Straights use event start with log-date fallback; parlays use their last bound leg and count once. Multi-sport parlays use `CROSS_SPORTS`. Date filters use the same slate functions as the leaderboard. Dated windows and monthly cells cannot allocate undated legacy aggregate totals, so they disclose their exclusion. All-time individual-sport recaps use the same assembled career-sport table as the dashboard, preventing legacy overlap from being counted twice. Best recap compares the eight presets for the chosen sport and respects the configurable minimum sample; it may select negative results if those are the best available.

The graphic toggles cover date/title, sport, net units, W–L–P, and ROI. Calendar date toggling hides the month and year heading while retaining calendar day numbers. Positive/negative day cells show their signed units and are aggregated from the same filtered rows as the monthly summary. Portrait (1080×1350), square (1080×1080), and story (1080×1920) exports are PNGs. New exports include a watermark above the stats and the historical performance disclaimer in the footer. The headline carries the period, so the graphic draws no separate date-range or pick-count line; the post caption still states the exact window in ET. The independent verification line requires a nonempty record made up entirely of SCL-verified positions — a parlay counts as verified only when every leg is. All-time recaps with imported career totals keep that source label. Saved PNGs preserve their original design.

### Design language

The graphic is drawn in the product's own type and palette, not a generic canvas default.

- **Faces.** Barlow Condensed for display headings, Barlow for UI labels, Inter for the ledger numerals - the jobs `SCL_DESIGN_CONTRACT.md` assigns them. `next/font` hashes each family, so `RecapStudio` resolves `--scl-font-display` / `--scl-font-ui` / `--scl-font-data` from the DOM and passes them to the renderer, which forces the faces through `document.fonts.load()` before drawing (canvas never fetches a webfont on its own). Weights are snapped to the ones `layout.tsx` actually loads, so nothing is drawn in a synthesised faux bold. The first pass hardcoded Arial and Arial Black.
- **Palette.** Tokens only, from the dark theme: ink surfaces, `--scl-pink` for conviction labels, `--scl-win` / `--scl-loss` for performance, and and the pink->blue wordmark ramp on the calendar rule and the stat plate hairlines. The gold plaque artwork and its cream and lime accents are gone - gold is not in the SCL system - and the stat plates are drawn from tokens, which also removed 36 image draws per export.
- **Verification.** An independently verified recap leads the footer with a green check and `Independently verified at`, because trust is the product. The check is stroked, not a glyph, so it cannot depend on font coverage.
- **Sample size.** The performance date line carries the settled pick count. There is no SPORT panel: the headline already reads "NBA LAST 30 DAYS RECAP" whenever a sport is chosen, and reads "ALL" otherwise, which is not a result. The slot carries win rate, the one figure nothing else on the card shows.
- **Identity.** The plate mirrors `CapperAvatar`, including the seed: the hue and the initials both come from the capper's **name**, so a tile is the same colour here as on their profile. Note the site's hash collides readily - "Jordan Mercer" and "Devonte Williamson" both land on hue 90.
- **Footer.** Two lines, not four. The wordmark used to sit between the trust label and the URL, which broke one sentence - `Independently verified at www.sportscappersleaderboard.com` - across three type sizes, a tinted pill and a border, and spelled the brand twice over; it is now a single centred line with the fine print beneath. On photographic layouts a scrim ramps the artwork onto brand ink over the bottom 196px (72px shallower than the four-line footer needed). Contrast there already passed - the artwork bottoms out near black, so the fine print measures 5.7:1 - so the scrim is composition, not a legibility fix. `src/lib/og/recap-contrast.test.ts` holds every drawn pair to WCAG 2.1 AA.
- **Contrast.** Every text pair the renderer draws is asserted against WCAG 2.1 AA in `src/lib/og/recap-contrast.test.ts`. That caught one real failure: loss red on its own 20% tint measured 3.67:1, so losing days read fainter than winning ones. `OG.lossOnTint` restores the balance at 5.27:1 against the win side's 5.14:1.

Text is fitted by stepping the font size down, never by letting canvas condense glyphs horizontally - a long record such as `1248-924-118` shrinks rather than squashing. Panel height is capped so a 1920px story spends its surplus on the gap between rows instead of on hollow boxes, and each panel centres its label and value as one pair.

The calendar reads month-left / year-right like the owner's reference, and closes on labelled Record / Net Units / ROI columns rather than one run-on line. Its grid is sized from the canvas instead of fixed constants: rows grow to fill the available height up to a cap that keeps cells near their 112px width, and whatever is left over is split evenly above and below so the block sits centred. Fixed steps left a six-week square month clearing the footer by 25px while a four-week story month left 824px of dead space beneath it; every month length now clears the footer by at least 40px and no single band of empty space reaches a third of the canvas.

## Social publishing behavior

Download and manual posting are supported. Instagram and Messages use browser/device file sharing where available, which attaches the PNG itself; the user chooses the target app. Every path that can only carry text — the X intent composer and the SMS fallback — saves the PNG to the user's downloads first, so "attach the graphic" is always true when it is said. Device sharing and clipboard support vary by browser. The UI does not claim a post was published.

Automatic/direct account posting is deliberately not connected: no OAuth accounts, platform permissions, or publishing backend were supplied. No messages or posts were sent while developing this feature. A future direct-publishing integration must preserve per-account authorization and show an explicit post review.

## Local verification

`/qa/capper-recaps` renders the real components with synthetic data for development-only UI checks, without a database connection or auth bypass. Production always returns 404 for this fixture. The actual dashboard route retains the normal capper auth/policy gate. Do not seed or migrate production to test this feature.

Focused tests: `npx tsx --test src/lib/recaps.test.ts src/lib/recap-graphic.test.ts src/lib/recap-export-settings.test.ts src/lib/recap-artwork-coverage.test.ts`. All of these run under `npm test`. Repository quality checks: typecheck, lint, formatting, and build.

Browser QA is `npm run qa:recaps` against a running `npm run dev`. It drives the fixture through both templates at all three sizes, the sport filter, best-recap discovery, caption/toggle parity, saved-capture persistence across a reload, every share dialog, remove-then-undo, the invalid custom range, and a 375px overflow check. Playwright is **not** a dependency of this repo — the `shot-*.mjs` scripts assume a global install — so this is a manual gate rather than a CI one, and the automated layout coverage in `recap-graphic.test.ts` is what runs on every push.
