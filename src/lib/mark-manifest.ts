/**
 * Static manifest of self-hosted league/team marks under `public/marks/`.
 *
 * A league that has a real logo uses it: the PNGs are the actual league marks,
 * pulled from ESPN's public CDN by `scripts/sync_league_marks.py` for
 * nominative identification. The drawn SVG sport icons from
 * `generate_league_marks.py` are a fallback for the four sports below that
 * have no single league logo to use.
 */

/** Uppercase keys with a real league logo PNG in public/marks/leagues/ */
export const LEAGUE_PNG_MARKS = new Set<string>([
  "NFL",
  "NBA",
  "MLB",
  "NHL",
  "WNBA",
  "SOCCER",
  "MMA",
  "UFL",
  "PGA",
  // Both college sports are identified by the NCAA roundel; ESPN publishes no
  // separate per-division mark.
  "NCAAF",
  "NCAAB",
]);

/**
 * Drawn sport icons, for sports with no real league logo to show.
 *
 * BOXING and TENNIS are not leagues — WBC/WBA/IBF/WBO and ATP/WTA each have
 * their own mark and none identifies the sport. CFL and NASCAR do have real
 * logos, but ESPN's CDN does not carry them; swap these out if a
 * rights-cleared source is added, keeping the same filenames.
 */
export const LEAGUE_SVG_MARKS = new Set<string>([
  "CFL",
  "NASCAR",
  "BOXING",
  "TENNIS",
]);

/** Any self-hosted league mark (png or svg). */
export const LEAGUE_MARKS = new Set<string>([
  ...LEAGUE_PNG_MARKS,
  ...LEAGUE_SVG_MARKS,
]);

/** Common free-text / synonym → canonical sport key. */
const LEAGUE_ALIASES: Record<string, string> = {
  BASEBALL: "MLB",
  "MAJOR LEAGUE BASEBALL": "MLB",
  "AMERICAN LEAGUE": "MLB",
  "NATIONAL LEAGUE": "MLB",
  BASKETBALL: "NBA",
  "NATIONAL BASKETBALL ASSOCIATION": "NBA",
  FOOTBALL: "NFL",
  "AMERICAN FOOTBALL": "NFL",
  "NATIONAL FOOTBALL LEAGUE": "NFL",
  HOCKEY: "NHL",
  "NATIONAL HOCKEY LEAGUE": "NHL",
  "COLLEGE FOOTBALL": "NCAAF",
  CFB: "NCAAF",
  "COLLEGE BASKETBALL": "NCAAB",
  CBB: "NCAAB",
  "NCAA FOOTBALL": "NCAAF",
  "NCAA BASKETBALL": "NCAAB",
  SOCCER: "SOCCER",
  MLS: "SOCCER",
  FOOTY: "SOCCER",
  FUTBOL: "SOCCER",
  UFC: "MMA",
  "MIXED MARTIAL ARTS": "MMA",
  GOLF: "PGA",
};

/** Normalize a sport/league string to a canonical uppercase key when possible. */
export function normalizeLeagueKey(key: string): string {
  const raw = key.trim();
  if (!raw) return "";
  const upper = raw.toUpperCase();
  if (LEAGUE_MARKS.has(upper)) return upper;
  if (LEAGUE_ALIASES[upper]) return LEAGUE_ALIASES[upper];
  const token = upper.split(/[\s/_-]+/)[0] ?? "";
  if (LEAGUE_MARKS.has(token)) return token;
  if (LEAGUE_ALIASES[token]) return LEAGUE_ALIASES[token];
  return upper;
}

/** `${SPORT}:${ABBR}` keys with a file in public/marks/teams/{sport}/ */
export const TEAM_MARKS = new Set<string>([
  ...[
    "ARI",
    "ATL",
    "BAL",
    "BUF",
    "CAR",
    "CHI",
    "CIN",
    "CLE",
    "DAL",
    "DEN",
    "DET",
    "GB",
    "HOU",
    "IND",
    "JAX",
    "KC",
    "LV",
    "LAC",
    "LAR",
    "MIA",
    "MIN",
    "NE",
    "NO",
    "NYG",
    "NYJ",
    "PHI",
    "PIT",
    "SEA",
    "SF",
    "TB",
    "TEN",
    "WSH",
  ].map((abbr) => `NFL:${abbr}`),
]);

/** Bump when replacing league mark binaries so CDN/browser caches refresh. */
const LEAGUE_MARK_ASSET_VERSION = "7";

/** Bump when replacing sportsbook logo PNGs (scripts/sync_book_marks.py). */
export const BOOK_MARK_ASSET_VERSION = "2";

/** Self-hosted trademark marks — PNG preferred; SVG monogram is fallback only. */
export const BOOK_PNG_MARKS = new Set<string>([
  "draftkings",
  "fanduel",
  "betmgm",
  "williamhill_us",
  "fanatics",
  "espnbet",
  "hardrockbet",
  "betrivers",
  "bovada",
  "betonlineag",
]);

export function bookMarkSrc(key: string): string | undefined {
  const normalized = key.trim().toLowerCase();
  if (!normalized || !BOOK_PNG_MARKS.has(normalized)) return undefined;
  return `/marks/books/${normalized}.png?v=${BOOK_MARK_ASSET_VERSION}`;
}

/** Legacy monogram SVG — used only when PNG fails to load. */
export function bookMarkMonogramSrc(key: string): string | undefined {
  const normalized = key.trim().toLowerCase();
  if (!normalized || !BOOK_PNG_MARKS.has(normalized)) return undefined;
  return `/marks/books/${normalized}.svg`;
}

export function leagueMarkSrc(key: string): string | undefined {
  const canonical = normalizeLeagueKey(key);
  if (!canonical) return undefined;
  if (LEAGUE_PNG_MARKS.has(canonical)) {
    return `/marks/leagues/${canonical.toLowerCase()}.png?v=${LEAGUE_MARK_ASSET_VERSION}`;
  }
  if (LEAGUE_SVG_MARKS.has(canonical)) {
    return `/marks/leagues/${canonical.toLowerCase()}.svg?v=${LEAGUE_MARK_ASSET_VERSION}`;
  }
  return undefined;
}

export function teamMarkSrc(sport: string, abbr: string): string | undefined {
  const sportUpper = normalizeLeagueKey(sport) || sport.trim().toUpperCase();
  const abbrUpper = abbr.trim().toUpperCase();
  if (!sportUpper || !abbrUpper) return undefined;
  const manifestKey = `${sportUpper}:${abbrUpper}`;
  if (!TEAM_MARKS.has(manifestKey)) return undefined;
  return `/marks/teams/${sportUpper.toLowerCase()}/${abbrUpper.toLowerCase()}.png`;
}
