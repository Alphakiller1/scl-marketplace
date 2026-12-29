# Social graphic contract

The law for every image SCL emits to a social network — the capper studio
(`/dashboard/recaps`), the admin studio (`/admin/recaps`), and anything a cron
posts on its own.

Companion to `docs/RECAP_AUTOPOST.md` (how a post is made) and downstream of
`docs/SCL_DESIGN_CONTRACT.md` (the tokens and faces it borrows). The design
language already written in `docs/CAPPER_RECAPS.md` and `docs/ADMIN_RECAPS.md`
stands; this document does not restate it. It adds the rules that only matter
once a machine, not a person, is the one pressing post.

## The one law

**The posted image is the studio image.**

Not "close to". Not "the same design". The same pixels, from the same code. A
graphic a person previewed and approved in the admin studio must be the graphic
that goes out at 8:30 on a Monday, including the day its figures changed.

Everything below exists to make that enforceable rather than hoped for.

## One renderer, not two

`src/lib/recap-graphic.ts` (1,227 lines) and `src/lib/admin-recap-graphic.ts`
(740 lines) draw onto a `CanvasRenderingContext2D`. A cron has no canvas. There
are two ways out, and only one of them survives contact with time.

**Re-implement the graphics for the server (Satori / `next/og`).** This is what
`src/app/api/og/honor/[id]` does, and for a single award card it is the right
tool. For these three graphics it means a second implementation of two thousand
lines of drawing code, in a different layout model, that must stay pixel-aligned
with the first one forever. It will not. The first fix to a row height lands in
one of them, and the posted graphic quietly stops being the previewed graphic —
the exact drift this site has already paid for elsewhere.

**Give the server a canvas (`@napi-rs/canvas`).** The existing draw functions
take a 2D context and run unchanged. One implementation, one place to fix a row
height, and parity by construction rather than by discipline.

**Take the canvas.** Keep the honors Satori route as it is — it works, it is
small, and converting it buys nothing.

### What has to be proved before committing to it

Verified: it is a prebuilt native binary (no node-gyp), it runs on the Node
runtime on Vercel, and since 1.2.0 `GlobalFonts.register` / `registerFromPath`
accept `{ weight, style, stretch }` descriptors — which is exactly what
`snapWeight` needs.

Unverified, and each one is a spike before any other work starts:

1. **Does it decode the WebP sport plates?** `recap-artwork.ts` draws
   `/assets/scl/recaps/*.webp`. If `loadImage` will not take WebP, the plates
   get PNG or JPEG siblings — not a redesign, but it has to be known on day one.
2. **Does it register WOFF2?** The app's nine faces are WOFF2 in
   `src/app/fonts/`. If not, TTFs go in `data/og/fonts/` beside the two already
   there, and a test asserts the two sets cover the same families and weights.
3. **Does the function stay inside its size and time budget** with the binary,
   nine faces and the plates bundled, from cold?
4. **`export const runtime = "nodejs"`.** The edge runtime cannot load it.

If (1) and (2) both fail badly, re-open the Satori question — but then the
parity test below becomes the only thing standing between us and drift, and it
gets stricter, not dropped.

### The parity test

A contract that cannot fail is a wish. This one fails like this:

- A fixture payload per kind × format (3 × 3) renders through the server path.
- Each render is compared against a committed golden PNG.
- The test fails on any pixel difference beyond a small anti-aliasing tolerance.
- Goldens are regenerated deliberately, in the PR that changes the design, and
  the diff is reviewed as a design change.

This is also the only honest way to answer "is the automated post as good as the
one we made by hand" — by looking at it, in CI, every time.

## Geometry

| Format   | Pixels      | Ratio | Where it may go    |
| -------- | ----------- | ----- | ------------------ |
| Portrait | 1080 × 1350 | 4:5   | Feed. The default. |
| Square   | 1080 × 1080 | 1:1   | Feed.              |
| Story    | 1080 × 1920 | 9:16  | Stories only.      |

Instagram's feed accepts 4:5 through 1.91:1 — portrait sits exactly on the tall
limit, which is why it is the default: it is the largest a feed post can be.

- **Never re-crop to fit.** A format that cannot go where it is being sent is
  refused, with a reason. Silently cropping a graphic changes a composition
  somebody approved.
- **Never upscale.** 1080 is the long-standing render width and the plates are
  authored for it.
- `height === 1080` is the `compact` branch in both renderers. Square is not
  portrait with less room; it is its own layout. Keep it that way.
- **Stories carry no caption.** Instagram ignores it. So everything the caption
  would have said — the window, the scope, the call to action — must already be
  on a story graphic, or the story is a picture of numbers with no claim
  attached.

### On X

X inherits the graphic unchanged, but not the geometry reasoning.

- **No 4:5 ceiling.** Portrait and square both post as they are. The tall limit
  that makes portrait Instagram's default is a Meta rule, not a universal one.
- **The timeline crops a tall image.** A portrait graphic is shown cropped in
  the feed and only opens in full when tapped, so anything a reader must see to
  understand the post — the headline, the window, the top rows — has to survive
  a centre crop. Confirm the current crop ratio before choosing a default;
  square is the safe pick if it turns out to be aggressive.
- **Story format does not go to X.** 9:16 has no equivalent there; it is just a
  very tall image that the timeline will crop hard.
- **5 MB, not 8.** X's limit is tighter than Instagram's. Our JPEGs are a few
  hundred kilobytes, so this is a guard, not a constraint.
- **X takes the bytes, not a URL.** The signed public image route exists for
  Meta's fetcher alone.

## Encoding

The studio exports PNG. Instagram takes **JPEG**.

- Convert with `sharp`, as `honor-image.tsx` already does for WebP:
  `.jpeg({ quality: 92, chromaSubsampling: "4:4:4" })`.
- **4:4:4, not the default 4:2:0.** These graphics are small bright type and
  single-pixel hairlines on dark ink; chroma subsampling is exactly what smears
  pink text on near-black.
- **Flatten onto the graphic's own ink first, never white.** The canvas may
  carry alpha; JPEG has none, and an un-flattened alpha channel turns
  transparent pixels black or white depending on who decodes it. The base
  differs by renderer — `OG.bg` (`#07090F`) under the admin graphics'
  `drawBackground`, `#040811` under the capper photographic path's
  `drawRecapPhoto` — so flatten onto the value that renderer fills, not onto a
  constant copied into the encoder.
- **sRGB, with the profile attached.** Instagram does not colour-manage
  helpfully; an untagged wide-gamut JPEG posts dull.
- Under 8 MB, which at 1080 × 1350 is not close.
- The PNG download in both studios **stays PNG**. JPEG is for the wire only.

## Type

The faces, their jobs and their weights are already law: Barlow Condensed for
display, Barlow for UI, Inter for the ledger numerals, at the weights
`snapWeight` permits — 600/700, 400/500/600/700, 500/600/700.

On a server, two new rules:

- **Register every weight explicitly, with descriptors.** The browser resolves
  the real family names from the CSS variables and hands them to the renderer.
  A server has no DOM to ask, so the family names are registered constants and
  the context is handed the same `RecapFonts` shape. The names must match what
  `snapWeight` and the draw calls expect, or every `fillText` silently falls
  back.
- **A missing font is a hard failure.** `@napi-rs/canvas` does not substitute a
  registered font for missing glyphs the way a browser does. That is a feature
  here: assert at render time that all nine faces registered, and throw if not.
  A graphic that renders in a fallback face is worse than no post — it looks
  like a counterfeit of our own brand. The first pass of the capper renderer
  hardcoded Arial and Arial Black; nothing may ship that can regress to that.
- No synthesised weights, ever. That rule is why `snapWeight` exists.

## Colour and contrast

- Tokens only, from `src/lib/og/tokens.ts` and the dark theme. No new hex in a
  renderer.
- The pink → blue wordmark ramp is the only gradient the design contract allows.
  Gold is not in the system.
- `src/lib/og/recap-contrast.test.ts` holds every drawn text pair to WCAG 2.1 AA.
  **Extend it to the three admin graphics** as part of this work. It has already
  caught one real failure (loss red on its own tint, 3.67:1, making losing days
  read fainter than winning ones); the admin graphics have had no such check.
- Contrast is asserted on the _JPEG_, not only the canvas, if quality ever drops
  below 92. At 92 with 4:4:4 the shift is immaterial — but then nobody may lower
  it without re-running the assertion.

## What every posted graphic must carry

Non-negotiable, every kind, every format, automated or not:

- The **verification line** — `Independently verified at www.<domain>`, built
  from `SCL_PUBLIC_DOMAIN`, as `admin-recap-graphic.ts` draws it. (Note:
  `docs/ADMIN_RECAPS.md` renders this line in capitals; the code does not. The
  code is the contract.)
- The **disclaimer** — `Historical SCL-tracked results. Past performance does not
guarantee future results.`
- The **period** and the **as-of date**. The owners' rule, and it matters more
  under automation than under a person: a scheduled graphic is generated
  unattended and may be screenshotted months later. The date is what stops it
  being passed off as current.
- The **scope the figures actually describe** — the window and the sport filter
  — stated on the graphic, not only in the caption, because an image travels
  without its caption.

And one rule automation adds:

- **A filtered board says it is filtered.** Positive-only keeps cappers up in
  both units and ROI and renumbers the survivors 1..N. A human picking that
  option knows what they chose. A viewer seeing a scheduled post does not. The
  graphic reads as a complete board, and under automation it is posted
  repeatedly, to the same audience, with the same framing. Either the ranking is
  the real leaderboard rank, or the card does not call the number a rank.
  Resolve this before the first armed schedule.

## Captions

- Instagram: 2,200 characters, 30 hashtags. **Only the first 125 show** before
  "more" — the window and the claim go first, the standings and the disclaimer
  after.
- A URL in an Instagram caption **is not clickable**. Write the domain as words
  people can retype or search, and keep the live link in the bio. A caption that
  reads "click the link below" is a caption nobody wrote for Instagram.
- X: 280, with a URL weighed as 23 characters exactly as the composer does. Over
  280 is refused at save time on a schedule, never truncated unattended. That
  rule is already in place; keep it.
- **Alt text on every post.** Generated from the rows the graphic draws — the
  kind, the window, and the top entries. Accessibility is non-negotiable on the
  site; a post is not an exception. Set it on the container if the field is
  supported, and verify it lands rather than assuming.

## Failure, at render time

A cron has nobody to look at a broken graphic. Each of these is a refusal, not a
best effort:

| Condition                          | What happens                                                   |
| ---------------------------------- | -------------------------------------------------------------- |
| A face did not register            | Throw. No post.                                                |
| A sport plate failed to decode     | Draw the neutral plate, as `recapPhotoUrl` already does. Post. |
| A capper logo 404s or times out    | Initials on the hue-seeded tile, as the site does. Post.       |
| Fewer rows than the kind requires  | No post. Record the count. Stay due.                           |
| The render exceeds its time budget | No post. Record it. Stay due.                                  |
| The JPEG exceeds 8 MB              | Throw. Something is wrong upstream; do not quietly re-encode.  |

A missing logo is cosmetic and the site already has an answer for it. A missing
font is not cosmetic — it changes what the brand looks like to everyone who sees
the post.

## The gate

Before an auto-posting PR merges:

- [ ] Parity test green: 3 kinds × 3 formats against committed goldens.
- [ ] Contrast test extended to the three admin graphics, green.
- [ ] All nine faces register on a cold production function; the assertion fails
      the render when one does not.
- [ ] A JPEG from the server path opened at 100% — hairlines intact, pink type
      not smeared, no black fringe from alpha.
- [ ] Story format cannot reach the feed, and the UI says what a story caption
      does.
- [ ] Every mandatory element present on all nine renders.
- [ ] `docs/SCL_UI_QUALITY_CHECKLIST.md` passed for the admin surfaces touched.
