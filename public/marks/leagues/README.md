# League marks

Self-hosted marks for `LeagueMark` (`/marks/leagues/{sportKey}.{png,svg}`).

- Filenames are the lowercased `SPORTS` keys in `src/lib/constants.ts`.
- Nominative identification of the league a play belongs to — not sponsorship
  or endorsement.

## PNG — the real league logos

`scripts/sync_league_marks.py` pulls these from ESPN's public logo CDN. Re-run
it after adding a sport, then bump `LEAGUE_MARK_ASSET_VERSION` in
`src/lib/mark-manifest.ts` so browser and CDN caches refresh.

NFL · NBA · MLB · NHL · WNBA · SOCCER (MLS) · MMA (UFC) · UFL · PGA (PGA Tour) ·
NCAAF and NCAAB (both the NCAA roundel — ESPN publishes no per-division mark).

## SVG — drawn sport icons, where no league logo exists

`scripts/generate_league_marks.py` draws these four. They are a deliberate
fallback, not a substitute for a logo that exists:

| Sport  | Why no logo                                                |
| ------ | ---------------------------------------------------------- |
| BOXING | Not a league. WBC/WBA/IBF/WBO each have their own mark.    |
| TENNIS | Not a league. ATP and WTA are separate tours.              |
| CFL    | A real logo exists; ESPN's CDN does not carry it.          |
| NASCAR | Likewise — ESPN serves only a generic steering-wheel icon. |

Replace any of these with rights-cleared official artwork when available, keeping
the same filename, and move the key from `LEAGUE_SVG_MARKS` to
`LEAGUE_PNG_MARKS` if it becomes a PNG.

## Dark UI

The app's default theme is dark (`--background: #07090f`, cards `#121a28`), so a
mark is checked against that, not against white. All eleven real logos read
cleanly there. UFL is the weakest: its black football body recedes into the
card and the white "UFL" lettering carries it. `LeagueMark` adds a 1px white
drop-shadow halo, which is what keeps dark silhouettes from disappearing
entirely — keep it if you restyle the component.
