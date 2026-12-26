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

- **Cadence** daily or weekly (with a weekday), at a minute Eastern.
- **Date window** optional `startsOn` / `endsOn` ET days, for a season — e.g.
  an NFL 7D recap every Monday at 8:30am ET from September to January.
- **Per-post captions** blank falls back to the generated caption. This is how
  one schedule promotes a free trial and another a different link.
- **Positive-only** per schedule.
- Schedules can be edited, paused, resumed and deleted.

`/api/cron/recap-schedules` runs every 15 minutes (`vercel.json`) behind
`CRON_SECRET`. For each active schedule `scheduleIsDue` decides:

- never twice in one ET day (`lastPostedDay`),
- never outside the date window,
- never before the posting minute,
- a slot missed to a deploy or a cold start still posts later that day.

The graphic is **re-rendered from the live leaderboard at posting time** and
never stored, so a schedule cannot publish a board the site has since
corrected.

### Rendering and publishing

All card types use the site’s SCL trophy in the masthead. The server renderer uses the studio drawing code with native Canvas2D paths and locally registered font weights. The offline sample script uses synthetic records and local images. It does not run a schedule or publish a post. Provider configuration and posting behavior are handled separately in `src/lib/recap-publisher.ts`.

## Files

| File                                           | Role                                                                    |
| ---------------------------------------------- | ----------------------------------------------------------------------- |
| `src/lib/admin-recaps.ts`                      | Pure logic: options, labels, captions, schedule due-ness, row filtering |
| `src/lib/admin-recap-graphic.ts`               | Canvas renderer for all three graphics                                  |
| `src/lib/queries/admin-recaps.ts`              | Board + honors payload (`getAdminRecapPayload`)                         |
| `src/lib/queries/recap-schedules.ts`           | Schedule list, soft-failing before the migration                        |
| `src/lib/actions/recap-schedule.action.ts`     | Create / update / pause / delete                                        |
| `src/lib/recap-publisher.ts`                   | Provider abstraction; refuses to claim a post                           |
| `src/lib/recap-schedule-runner.ts`             | The cron's work                                                         |
| `src/app/api/admin/recaps/route.ts`            | Admin-gated board reads for filter changes                              |
| `src/app/api/cron/recap-schedules/route.ts`    | Cron entry point                                                        |
| `src/app/(admin)/admin/recaps/page.tsx`        | The tab                                                                 |
| `src/components/scl/admin-recap-studio.tsx`    | Generator + captions + sharing                                          |
| `src/components/scl/admin-recap-schedules.tsx` | Schedule list + form                                                    |
