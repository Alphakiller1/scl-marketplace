# Admin Recaps (`/admin/recaps`)

Site-admin social graphics, generated from the public leaderboard. The tab sits
to the right of **Email Cappers** in the admin nav.

This is the site-wide counterpart to the capper studio in
`docs/CAPPER_RECAPS.md`. Both draw on a canvas, in the product's own faces, and
neither claims a post was published.

## The three recaps

| Recap                     | What it draws                                                                     | Rows        |
| ------------------------- | --------------------------------------------------------------------------------- | ----------- |
| **Site Wide Performance** | The top cappers for a window and sport, with record and the ranked figure         | up to 10    |
| **Top 3 Cappers**         | One podium card per capper — trophy, logo, handle, record / units / sports / ROI% | 3 cards     |
| **Honors**                | The month's honors, ranked descending by units or ROI%                            | every award |

All three read the same windows as the public leaderboard
(`LEADERBOARD_WINDOWS`): 1D, 7D, 14D, 30D, calendar month, 90D, YTD, All Time —
with a sport filter, and `ALL` for every sport. Ranking by **units** or
**ROI %** sorts the board on the server, so the rows are always in the order the
printed figure implies.

### Graphic layout and verification

The table keeps the trophy above the column headings. Ten rows fit every format. A single capper gets a standalone award layout with the chosen metric. Podium cards put the place inside the trophy, with the capper and stat plate below it. The honors table pairs each sport with an icon. Every export shows the period, as-of date, watermark, public URL and historical-results disclaimer.

Only nonempty records with evidence for every displayed result receive the green verification line. A parlay requires every leg, including a check that the query returned the whole set. Account email verification is separate. Missing evidence gets neutral wording and imported totals keep a source label. A podium card checks its own capper and honors check their award winners. Marketing copy stays in the caption.

See [the offline sample command](CAPPER_RECAPS.md#design-language) for every format.

### Positive cappers only

On by default. Keeps only cappers up in **both** units and ROI, then renumbers
the survivors 1..N — a filtered board that renders 1, 4, 7 reads as though six
cappers were removed for cause.

## Captions

Two captions, generated per recap and editable:

- **Instagram** — long form: the standings in full, the pitch, the disclaimer,
  and the link to the scope the graphic claims.
- **X** — the top three and the scope, with a live counter. The counter weighs
  a URL as 23 characters, exactly as the X composer does, so a caption that
  fits is never reported as over.

An X caption over 280 is refused at save time on a schedule, rather than
truncated silently when nobody is watching.

## Sharing

Download the PNG, or hand off to Instagram / X through the same dialog the
capper studio uses. **Nothing is posted automatically from this screen.**

## Scheduler

Schedules live in `scl."RecapSchedule"` and are managed on the same page.

- **Cadence** daily, weekly (with a weekday), monthly or quarterly (with a day
  of the month, 1-28), at a minute Eastern. Quarterly posts in January, April,
  July and October. Picking either one sets the timeframe to the month or
  quarter that just ended.
- **First day of a period.** "This month", "this quarter" and "year to date"
  have no completed days on day one, so the recap covers the period that just
  ended (`resolveRecapWindow`). January 1 posts the full previous year.
- **Date window** optional `startsOn` / `endsOn` ET days, for a season — e.g.
  an NFL 7D recap every Monday at 8:30am ET from September to January.
- **Per-post captions** blank falls back to the generated caption. This is how
  one schedule promotes a free trial and another a different link.
- **Positive-only** per schedule.
- Schedules can be edited, paused, resumed and deleted.
- **Run now** posts one schedule immediately instead of waiting for its slot.
  It skips due-ness and nothing else: an inactive schedule, an empty board and
  a missing provider behave exactly as they would at the scheduled minute, so
  the button rehearses the real run. A successful run stamps `lastPostedDay`,
  which uses up that schedule's post for the ET day.

`/api/cron/recap-schedules` runs every 15 minutes (`vercel.json`) behind
`CRON_SECRET`. For each active schedule `scheduleIsDue` decides:

- never twice in one ET day (`lastPostedDay`),
- never outside the date window,
- never before the posting minute,
- a slot missed to a deploy or a cold start still posts later that day.

The graphic is **re-rendered from the live leaderboard at posting time** and
never stored, so a schedule cannot publish a board the site has since
corrected.

### Turning autoposting on

The Recaps tab has an **Automatic posting** panel that reports which of the
three steps is outstanding, because each has a different fix and a scheduler
that posts nothing looks identical from the outside:

1. `RECAP_PUBLISH_PROVIDER=x` in the production environment (X is the only
   wired provider), then redeploy.
2. `X_CLIENT_ID` / `X_CLIENT_SECRET` from the X developer app, as an OAuth 2.0
   confidential client. Set `X_OAUTH_REDIRECT_URI` when the deploy origin is
   not the apex domain — X matches it byte for byte.
3. **Connect X** in that panel. Be signed into X as the SCL posting account in
   the same browser first: the consent screen binds the token to whoever is
   logged in there, and a token for the wrong account is not recoverable.

The panel then shows the handle, the granted scopes and the renewal time.
Missing `media` is called out separately because the connection can still post
text while being unable to upload the graphic. `SocialToken.lastError` surfaces
there too — non-null means a human must re-authorize.

Confirm the whole chain with **Run now** on a schedule rather than waiting for
the cron.

### Rendering and publishing

All card types use the site’s SCL trophy in the masthead. The server renderer uses the studio drawing code with native Canvas2D paths and locally registered font weights. The offline sample script uses synthetic records and local images. It does not run a schedule or publish a post. Provider configuration and posting behavior are handled separately in `src/lib/recap-publisher.ts`.

## Files

| File                                            | Role                                                                    |
| ----------------------------------------------- | ----------------------------------------------------------------------- |
| `src/lib/admin-recaps.ts`                       | Pure logic: options, labels, captions, schedule due-ness, row filtering |
| `src/lib/admin-recap-graphic.ts`                | Canvas renderer for all three graphics                                  |
| `src/lib/queries/admin-recaps.ts`               | Board + honors payload (`getAdminRecapPayload`)                         |
| `src/lib/queries/recap-schedules.ts`            | Schedule list, soft-failing before the migration                        |
| `src/lib/actions/recap-schedule.action.ts`      | Create / update / pause / delete                                        |
| `src/lib/recap-publisher.ts`                    | Provider abstraction; refuses to claim a post                           |
| `src/lib/queries/recap-publishing.ts`           | Readiness of the publishing chain, and the one blocker left             |
| `src/lib/recap-publishing-notices.ts`           | Owner-facing wording for the OAuth callback's `?x=` codes               |
| `src/components/scl/admin-recap-publishing.tsx` | Automatic posting panel: steps, connection detail, Connect X            |
| `src/lib/recap-schedule-runner.ts`              | The cron's work                                                         |
| `src/app/api/admin/recaps/route.ts`             | Admin-gated board reads for filter changes                              |
| `src/app/api/cron/recap-schedules/route.ts`     | Cron entry point                                                        |
| `src/app/(admin)/admin/recaps/page.tsx`         | The tab                                                                 |
| `src/components/scl/admin-recap-studio.tsx`     | Generator + captions + sharing                                          |
| `src/components/scl/admin-recap-schedules.tsx`  | Schedule list + form                                                    |
