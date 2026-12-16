# Auto-posting SCL recaps to Instagram and X

The contract for letting `/api/cron/recap-schedules` post on its own, without a
person in the loop.

This is the operational half. The visual half — what the posted image must look
like, and the rule that keeps it identical to the one the studio draws — is
`design/SOCIAL_GRAPHIC_CONTRACT.md`. Read both before writing code.

> **Depends on unmerged work.** The schedule model, the cron, the studio and
> `src/lib/recap-publisher.ts` described here are the admin-recaps feature
> documented in `docs/ADMIN_RECAPS.md`. At the time this contract was written
> that feature was in the working tree and not yet on `main`. Nothing below can
> ship before it does.

## What is missing today, exactly

`docs/ADMIN_RECAPS.md` already names the two gaps, and they are the whole job:

1. **No provider.** `publishRecap` returns `not_configured` and the run records
   what it would have posted.
2. **No server-side renderer.** The graphics are drawn on a browser canvas. A
   cron has no canvas.

Everything else — cadence, due-ness, the ET day guard, per-schedule captions,
the date window, positive-only filtering, the admin UI — is built and behaves.
A due schedule today leaves `lastPostedDay` unset on purpose, so it stays due
and nothing is silently skipped. **That behaviour is load-bearing and does not
change.** Auto-posting adds a success path to it; it must not add a way to
record a success that did not happen.

## The decision: post directly, through each network

Three ways to put an image on Instagram from a server:

| Route                           | Cost        | What it adds                                     | What it costs us                                                                                   |
| ------------------------------- | ----------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| **Instagram Graph API, direct** | free        | nothing to buy, nothing between SCL and the post | we own token refresh and retries                                                                   |
| Buffer / Metricool              | monthly fee | handles tokens, covers X in the same call        | a second place a post can die quietly, and an account SCL does not have                            |
| Zapier / Make                   | monthly fee | fastest to wire                                  | the graphic still has to come from somewhere public, so it solves nothing we are actually stuck on |

**Take the direct route for Instagram.** The hard part of this job is rendering
the graphic on a server and serving it at a public URL; every third-party
provider needs that same public URL, so none of them removes the work that is
actually blocking us. A provider only buys token handling, and token handling is
one cron and one alert.

Keep `RecapPublishProvider` as the seam. Add `"instagram"` to it. If X
auto-posting is wanted later, Buffer can be added behind the same interface
without touching the runner — the schedules already carry an X caption.

## What the owner has to do once (Instagram)

Posting needs a Meta app and a professional Instagram account. None of this is
code, and none of it can be done from this repo.

1. The SCL Instagram account must be a **Business or Creator** account. Personal
   accounts cannot be posted to by any API, by anyone.
2. Create a Meta app at developers.facebook.com and add the **Instagram** product.
3. Use **Instagram API with Instagram Login**. It does not require a Facebook
   Page, which the Facebook Login variant does. One less thing to keep alive.
4. Add the SCL Instagram account as an **Instagram Tester** on the app and accept
   the invitation from the account.
5. Generate a long-lived access token with the
   **`instagram_business_content_publish`** permission, and record the account's
   IG user id.
6. Put both in Vercel production environment variables (below). They are
   credentials: they never enter the repo, and `.env.example` gets placeholders
   only.

**App Review is not needed to post to an account you own.** A development-mode
app with Standard Access covers accounts that hold a role on the app. Review and
Business Verification only become necessary to post on behalf of _other people's_
accounts — which SCL is not doing and should not start doing without a separate
decision.

## Tokens expire, and that is how this breaks

The single most likely way auto-posting dies is a token quietly lapsing.

- The long-lived token lasts **60 days**.
- It can be refreshed once it is at least **24 hours old** and still valid; each
  refresh grants another 60 days.
- **Once it expires there is no refresh.** Someone has to re-authorise by hand.

So:

- A cron refreshes the token on a schedule, at **day 45–50, never day 59**. A
  refresh that fails on day 59 leaves no room to try again.
- Store `expiresAt` from the exchange and check it on every run.
- **When the token is inside 14 days of expiry, or a refresh fails, email the
  owner.** SCL has a mailer; use it. A silent auto-poster that stopped three
  weeks ago is worse than one that was never built, because nobody is watching
  the feed for an absence.
- The schedules page shows token state in words — healthy, expiring, expired —
  not a green dot.

Treat a refresh failure as an incident, not a log line.

## The publish flow

Per due schedule, in the cron:

1. **Guard.** Auto-posting is not paused globally, this schedule has
   `autoPost` on and at least one network selected, a provider is wired, and
   the token for that network exists and is unexpired. Any no → the existing
   `not_configured` path, which leaves `lastPostedDay` unset.
2. **Build the payload** from the live leaderboard, exactly as the runner does
   now (`getAdminRecapPayload` → `scheduleRows`).
3. **Refuse to post a board that is not final.** See _What may never be posted_.
4. **Check the quota** with `GET /{ig-user-id}/content_publishing_limit`. Do not
   hardcode a number: published limits are variously documented as 25, 50 and
   100 per rolling 24 hours, and the endpoint is the only honest source. No
   quota left → record it and leave the schedule due.
5. **Render** the graphic server-side (`design/SOCIAL_GRAPHIC_CONTRACT.md`) and
   expose it at a signed public URL (below).
6. **Create the container.** `POST /{ig-user-id}/media` with `image_url`, the
   caption, `media_type` for the format, and alt text.
7. **Wait for the container** — `GET /{container-id}?fields=status_code` until
   `FINISHED`. Images are usually immediate; bound the poll and give up rather
   than hold the function open. Containers expire after 24 hours.
8. **Publish.** `POST /{ig-user-id}/media_publish` with `creation_id`. The
   response carries the media id. **Only now is the post real.**
9. **Record** `lastPostedDay`, `lastPostedAt`, the media id and the permalink.
   Anything short of a media id is not a post and must not stamp the day.

Steps 6–8 are the only steps that may conclude "posted". A 200 on the container
is not a post; it is a draft Meta is holding for 24 hours.

## The image has to be publicly fetchable (Instagram only)

Meta's servers fetch `image_url` themselves. This is the part that quietly
defeats most attempts:

- The admin recap routes are admin-gated and return a sign-in shell to a
  stranger. Meta would "fetch" that and fail, or worse, succeed on an HTML body.
- Vercel Deployment Protection blocks preview URLs. **Only production can feed
  Instagram.** Do not try to demo this from a preview deployment.

**Serve the image from a signed, public, short-lived route.**

- `GET /api/social/recap-image?spec=<base64url>&exp=<unix>&sig=<hmac>` → `image/jpeg`.
- `sig` is HMAC-SHA256 over `spec.exp` with `RECAP_IMAGE_SECRET`, compared with a
  timing-safe equal. A bad or missing signature is a **404**, not a 403 — an
  error that distinguishes the two tells an attacker the route's shape.
- `exp` is at most 60 minutes out.
- The route is public, sets `X-Robots-Tag: noindex`, sets no cookie, and reads no
  session.
- `spec` carries only the render inputs the studio already puts in a URL — kind,
  window, sport, metric, format, honors period, positive-only, and the ET day.
  **It carries no row data**, so a signed URL cannot be edited into a graphic
  that says something the live board does not.
- Cache briefly (`s-maxage=300`). Meta may fetch more than once, and a cold
  re-render per fetch is how this starts timing out.

The graphic is still **never stored**. It is re-rendered from the live board at
fetch time, which is the rule that stops a schedule publishing a board the site
has since corrected.

_Fallback, if Meta's fetcher proves impatient with a cold render:_ write the JPEG
to Vercel Blob with a short TTL, pass that URL, and delete it after the publish
returns. It costs us the "nothing is stored" property, so it is a fallback and
not the plan.

## Format decides the media type, and one format cannot go to the Instagram feed

| Studio format | Pixels      | Ratio | Instagram                                        |
| ------------- | ----------- | ----- | ------------------------------------------------ |
| Portrait      | 1080 × 1350 | 4:5   | Feed. The tallest the feed accepts. **Default.** |
| Square        | 1080 × 1080 | 1:1   | Feed.                                            |
| Story         | 1080 × 1920 | 9:16  | **Stories only** (`media_type=STORIES`).         |

The feed accepts 4:5 through 1.91:1. A 9:16 story sent to the feed is rejected
with error 36003 / subcode 2207009. So:

- The publisher derives `media_type` from the schedule's format. It never
  guesses, and never silently re-crops a graphic the owner chose.
- **Stories ignore the caption.** A story schedule's Instagram caption posts
  nowhere. Either the UI says so at save time, or story schedules are refused in
  v1. Do not ship a field that does nothing.
- Stories vanish after 24 hours. A story-only schedule produces no permanent
  record of the post; the admin list should not imply otherwise.

## What may never be posted

Automation removes the person who would have noticed. These are the guards that
replace them.

- **No open window.** The recap's window must end on a completed ET slate day. A
  "today" board posted at 8:30am is a board of nothing.
- **No ungraded plays in the window.** If anything inside the window is still
  pending, the figures will move. Hold the post; stay due; try the next run.
- **No pending regrade on a capper on the card.** A regrade or injury-protection
  request that is accepted after the post changes a record SCL has just
  published as verified. This is the reputational one.
- **No thin board.** A "Top 10" with four rows is not a top ten. Set a minimum
  per kind and refuse below it, as the existing `no_rows` outcome already does
  for zero.
- **Nothing the public site does not already show.** Every figure on a posted
  graphic must be visible to a signed-out visitor on the live leaderboard. The
  post is an advert for the board, not a second source of truth.
- **No test accounts.** Ghost and `isTest` accounts are excluded, as the public
  board excludes them.

Each refusal records its reason in `lastError`, leaves `lastPostedDay` unset, and
stays due. A refusal is a normal outcome, not an error state.

## Idempotency

One post per schedule per ET day. That rule already exists (`lastPostedDay`) and
survives a cron that fires twice, a retry, and a cold start.

Add one more: the **media id is the receipt**. If the publish call times out
after Meta accepted it, the next run must not post again. Record the container id
before publishing; on the next run, if a container id exists for today with no
media id, query it before creating a new one.

## The control surface is the Recaps tab, not an environment variable

The owner configures a recap on `/admin/recaps` — kind, window, sport, metric,
format, cadence, time, date window, captions, positive-only. **Auto-posting is
configured in the same place, on the same schedule, and nowhere else.**

An environment variable that decides whether a schedule posts is a setting only
a developer can change. The owner would have to ask for a deploy to pause a
recap, switch it from Instagram to X, or try a week in draft. That is the wrong
shape for something they own.

So the split is:

| Lives in the environment                     | Lives in the database, edited in the UI |
| -------------------------------------------- | --------------------------------------- |
| Credentials and secrets                      | Whether a schedule posts at all         |
| Which route is wired (direct, service, none) | Which networks it posts to              |
| The image-signing key                        | Whether it is in draft mode             |

### Per schedule

Three new controls on the schedule form, beside the ones already there:

- **Post automatically** — off by default. Off means the run does everything
  except publish and records what it would have sent. This is the dry run, and
  it is a per-schedule switch rather than a global one so a new recap can be
  trialled while a proven one keeps posting.
- **Instagram** / **X** — which networks this schedule posts to. Either, both,
  or neither. A schedule with no network selected cannot have **Post
  automatically** on; the form refuses it rather than saving something inert.
- The X caption's 280-character limit is already enforced at save time. That
  rule now also gates the X checkbox: **a schedule whose X caption is over the
  limit cannot be set to post to X.** Catching it in the form is the whole
  point — at 8:30 on a Monday there is nobody to tell.

### Across all schedules

A connection panel at the top of the tab, read-only except for one switch:

- **Instagram** — connected or not, which account, and how many days until the
  token expires. Amber inside 14 days, red when expired.
- **X** — connected or not, and which account.
- **Pause all auto-posting** — one switch that stops every schedule publishing
  without editing any of them. The kill switch belongs where the owner can
  reach it at speed, not in a deploy.

### The rule that ties it together

**A schedule cannot be set to auto-post to a network that is not connected.**
The form refuses it and says why. Everything else in this system fails at the
moment of posting, hours later, into a `lastError` nobody is watching; this one
failure is knowable while the person is still looking at the screen.

The runner reads these settings on every run. It never caches them, because the
owner flipping **Pause all** has to take effect on the next tick, not the next
deploy.

## X

X differs from Instagram in three ways that matter to the build.

**It takes the image, not a link to the image.** The bytes are uploaded
directly, so the signed public image route is an Instagram requirement only.
The X path is the simpler of the two.

**It bills per post.** X closed its free tier and its $200 Basic tier to new
developers in February 2026 and moved to pay-per-use. Reported rates are around
$0.015 a post, and around $0.20 when the post contains a link — ours will,
because the caption points at the leaderboard. At one post a day that is a few
dollars a month, but it is a real meter and the figures above come from
third-party write-ups. **Confirm the live rates at `docs.x.com` before arming
it**, and record the cost per post somewhere the owner can see it.

**Write access is not the default.** An app created with read-only permission
connects without complaint and then refuses to post. Assert the app's
permission at connection time and surface it in the connection panel, rather
than discovering it on the first scheduled run.

Everything else holds: the same graphic, the same guards, the same rule that
only a real post id stamps the day. The X caption and its 280-character counter
already exist.

## Environment

Credentials only. Nothing here decides whether a recap posts — that is the
Recaps tab's job.

```
# Social auto-posting (production only; previews cannot be fetched by Meta)
RECAP_PUBLISH_PROVIDER=""            # direct | service | empty for none
RECAP_IMAGE_SECRET=""                # HMAC key for signed public image URLs

# Instagram
INSTAGRAM_USER_ID=""                 # the professional account's IG user id
INSTAGRAM_ACCESS_TOKEN=""            # long-lived, instagram_business_content_publish
INSTAGRAM_TOKEN_EXPIRES_AT=""        # ISO date, for the expiry warning

# X
X_API_KEY=""
X_API_SECRET=""
X_ACCESS_TOKEN=""                    # for the SCL account, with write access
X_ACCESS_TOKEN_SECRET=""

# Only when RECAP_PUBLISH_PROVIDER=service
RECAP_SERVICE_API_KEY=""
```

`RECAP_PUBLISH_PROVIDER` says which route is wired, because that is a
deployment fact. It does not say whether anything posts: a wired route with
every schedule set to draft posts nothing, and that is a valid state.

Placeholders in `.env.example`, values in Vercel. No token, ever, in the repo or
in a workflow input — the odds-key incident in `AGENTS.md` is the precedent:
Actions masks `secrets.*` and nothing else.

## Schema

Additive, to `RecapSchedule`:

```prisma
  /// Publish for real. Off means render, caption, check every guard and
  /// record what would have gone out. Off is the default: a schedule that
  /// starts posting the moment it is created is a trap.
  autoPost        Boolean @default(false)
  /// Which networks this schedule posts to. Both may be false.
  postInstagram   Boolean @default(false)
  postX           Boolean @default(false)
  /// The id of the last real post on each network. Proof, not a flag.
  lastMediaId     String?
  lastXPostId     String?
  /// Permalinks, so the admin list links to what actually went out.
  lastPostedUrl   String?
  lastXPostedUrl  String?
  /// A container created but not yet confirmed published, with its ET day.
  pendingMediaId  String?
  pendingMediaDay String?
```

Nullable or defaulted, no backfill. Every existing schedule therefore lands
with `autoPost` false and no network selected, which is exactly today's
behaviour: nothing posts until somebody chooses it.

The global pause is one row of its own — follow `OddsControlConfig`, which
already does this job for the odds cadence rather than inventing a second
pattern.

Migration in `scl`, never `public`.

## Rollout

Do not arm this in one step.

1. **Renderer.** Server-side rendering only, behind the existing admin preview.
   Prove parity with the studio (`design/SOCIAL_GRAPHIC_CONTRACT.md`).
2. **Signed image route.** Public, signed, noindex. Confirm Meta can fetch it in
   production by fetching it from outside the network.
3. **Dry run.** Every schedule with **Post automatically** off — which is
   where they all start. The cron renders, builds the caption, checks every
   guard, and records what it would have posted. Let it run a week. Read the
   week.
4. **One schedule, armed.** A single daily recap at a quiet hour. Watch the feed.
5. **The rest.**

The kill switch is **Pause all auto-posting** on the Recaps tab, and it takes
effect on the next cron tick. It returns the system to exactly today's
behaviour: schedules stay due, nothing posts, reasons are recorded. Clearing
`RECAP_PUBLISH_PROVIDER` does the same thing from the deploy side if the UI is
ever unreachable.

## Not in scope

Named so nobody assumes them:

- **Reels and carousels.** Different container types and different rules.
- **Capper-initiated auto-posting.** `/dashboard/recaps` stays manual. SCL's own
  account posting on a schedule is one decision by one owner; hundreds of
  cappers' accounts posting through SCL's app is a different product with a
  different review requirement.
- **Comment and DM automation.** Different permissions, different policy surface.

## Sources

Meta's published limits and the third-party guides around them disagree in
places — notably the daily post cap. Where they disagree, this contract queries
the API instead of picking a number.

- [Publish Content using the Instagram Platform](https://developers.facebook.com/docs/instagram-platform/content-publishing/)
- [IG User Media reference](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media/)
- [Instagram API publishing limits and requirements (2026)](https://blog.lots.social/instagram-api-publishing-limits-and-requirements)
- [Instagram Graph API: production guide](https://bundle.social/blog/instagram-graph-api)
- [Instagram API app review: do you need it?](https://electricblaze.com/developer/instagram-feed/app-review.html)
