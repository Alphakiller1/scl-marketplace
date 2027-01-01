/**
 * Pure odds-board normalization + per-book attribution (M4 PR-2).
 * No network / no server-only — unit-testable. Fetch lives in odds-api.ts.
 */

import { etYmd } from "@/lib/et-day";
import { MMA_WINNING_METHOD } from "@/lib/mma-winning-method";
import { resolveKnownTeam } from "@/lib/teams";
import {
  isBookKey,
  pickFormFallsBackOutsideRail,
  PICK_BOARD_BOOKS,
} from "@/lib/books";
import {
  PERIOD_MARKET_LABEL,
  parsePeriodMarket,
  segmentShortLabel,
} from "@/lib/period-markets";
import {
  boardPriceIsPlausible,
  impliedProbFromAmerican,
  isLinelessPropMarketKey,
  propMarketLabel,
  type RawEventOdds,
} from "@/lib/odds-verify";
import {
  BTTS_LABEL,
  BTTS_MARKET_KEY,
  bttsSelectionText,
  DOUBLE_CHANCE_LABEL,
  DOUBLE_CHANCE_MARKET_KEY,
  DRAW_NO_BET_LABEL,
  DRAW_NO_BET_MARKET_KEY,
  FIRST_HALF_RESULT_LABEL,
  FIRST_HALF_RESULT_MARKET_KEY,
  isBttsMarket,
  isDoubleChanceMarket,
  isDrawNoBetMarket,
  isFirstHalfResultMarket,
  parseBttsSelection,
} from "@/lib/soccer-markets";
import {
  isTeamTotalMarket,
  parseTeamTotalSelection,
  TEAM_TOTAL_LABEL,
  TEAM_TOTAL_MARKET_KEYS,
  teamTotalSelectionText,
} from "@/lib/team-total-markets";

/** American ≥ this (longshot) or ≤ {@link EXTREME_AMERICAN_FAVORITE} → operator-review flag. */
export const EXTREME_AMERICAN_LONGSHOT = 900;
/** American ≤ this (heavy favorite) → operator-review flag. */
export const EXTREME_AMERICAN_FAVORITE = -2000;

/** True when an American price warrants quiet operator review (never auto-blocked). */
export function isExtremeAmericanOdds(american: number): boolean {
  return (
    american >= EXTREME_AMERICAN_LONGSHOT ||
    american <= EXTREME_AMERICAN_FAVORITE
  );
}

export type OddsSelection = {
  label: string;
  market: string;
  selection: string;
  side: string;
  line?: number;
  player?: string;
  featured?: boolean;
  /**
   * How many books posted this rung on a featured market key (`spreads` /
   * `totals`). DraftKings dumps alt run lines on `spreads`, so total
   * `bookPrices` is the wrong signal for which row is the consensus featured
   * line — a juiced −1.5 can have the same two books as a −110 alt.
   */
  featuredBookCount?: number;
  oddsAmerican: number;
  /** Odds API bookmaker key for the displayed (best) price. */
  book?: string;
  /** Per-book American prices; missing key → honest null via {@link getOddsForBook}. */
  bookPrices?: Record<string, number>;
  /** Bookmaker `last_update` ISO keyed by book for active-book display. */
  bookCapturedAt?: Record<string, string>;
  /** Bookmaker `last_update` ISO for the displayed book, when the feed provides it. */
  oddsCapturedAt?: string;
};

export type OddsEvent = {
  id: string;
  sport: string;
  /** Soccer league key (EPL, MLS, …) when sport is SOCCER. */
  league?: string;
  commenceTime: string;
  home: string;
  away: string;
  selections: OddsSelection[];
};

export type OddsBoardOpts = {
  /**
   * Optional book filter. Empty/omitted uses {@link PICK_BOARD_BOOKS} (Best of
   * the five pick-form books) and does not fall back to other US books.
   * A non-empty list still prefers those keys, then the rest of the payload.
   */
  books?: readonly string[];
  /** SCL sport. Tennis game spreads/totals live on Bovada/BetRivers, not the five. */
  sport?: string;
  /** Optional owner-selected market keys for a managed population run. */
  markets?: readonly string[];
  /** Optional owner-selected competition/tournament keys. Empty means automatic. */
  leagues?: readonly string[];
  /** A refresh: go to the provider, never to a cached provider response. */
  fresh?: boolean;
};

/**
 * Pick-form default: Best among the five books, no Bovada/ESPN BET fallback —
 * except tennis, where those five usually post moneyline only and the game
 * spread/total lives on the rest of `regions=us`.
 */
export function resolveBoardBooks(
  books?: readonly string[],
  sport?: string,
): {
  preferred: readonly string[];
  fallbackToAll: boolean;
} {
  const known = (books ?? []).filter(isBookKey);
  if (known.length > 0) {
    return { preferred: known, fallbackToAll: true };
  }
  return {
    preferred: PICK_BOARD_BOOKS,
    fallbackToAll: pickFormFallsBackOutsideRail(sport),
  };
}

export type BoardSelectionClaim = {
  market: string;
  side: string;
  line?: number;
  player?: string;
  oddsAmerican: number;
  book?: string | null;
  /**
   * The board's selection text for this claim ("Milwaukee Brewers Over 2.5").
   * Only a team total needs it — see {@link sameTeamTotalClub}.
   */
  selection?: string;
};

function sameOptionalText(a?: string, b?: string): boolean {
  return (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();
}

/**
 * Does the claim name the same club as the board row?
 *
 * Only team totals need asking. A team total prices ONE club's runs but stores
 * the club in its selection text alone: `market`, `side` (plain Over/Under),
 * `line` and `player` (empty) are IDENTICAL for both clubs at the same rung. So
 * every other field here can match the opponent's row, and a Brewers claim could
 * be confirmed against the Cubs line — the same cross-club mix-up that once
 * re-priced a Red Sox pick at the opponent's number (see `team-total-markets`).
 *
 * A label neither side can parse falls through as a match rather than rejecting
 * a valid pick; identity there is no weaker than it was before this check.
 */
function sameTeamTotalClub(
  selection: OddsSelection,
  claim: BoardSelectionClaim,
): boolean {
  if (!isTeamTotalMarket(selection.market)) return true;
  const boardClub = parseTeamTotalSelection(selection.selection)?.team;
  const claimedClub = parseTeamTotalSelection(claim.selection ?? "")?.team;
  if (!boardClub || !claimedClub) return true;
  return sameOptionalText(boardClub, claimedClub);
}

/** Every covered book's price on this row — the set a claim is bounded against. */
function availableBoardPrices(selection: OddsSelection): number[] {
  const prices = Object.values(selection.bookPrices ?? {}).filter(
    (price): price is number => typeof price === "number",
  );
  return prices.length > 0 ? prices : [selection.oddsAmerican];
}

/**
 * Server-side confirmation of a line previously rendered by the SCL board.
 *
 * IDENTITY is exact: market, side, line, player, and — for a team total — the
 * club. PRICE is bounded, not matched.
 *
 * It used to be matched, and that quietly broke pick entry. The board's cached
 * price for a selection is overwritten in place on every refresh (identity in
 * `mergeEventBoardSelections` excludes the price), and the event board refreshes
 * on a ten-minute window, so the number a capper tapped is routinely gone by the
 * time they submit. Replaying 248 real legs logged over 48 hours against the
 * cached rows they were captured from, exact matching confirmed 12.9% of them.
 * Singles survive that — `createPlays` reports per line and still writes the
 * good ones — but a parlay is all-or-nothing, so one drifted leg killed the
 * whole slip. It also contradicted this path's own stated contract, which is
 * that submission never re-prices a selected line.
 *
 * So the question asked here is SCL's documented one (`odds-verify`): not "is
 * this still the price?" but "could this price plausibly have been obtained?" —
 * the one-sided {@link boardPriceIsPlausible} bound. Fraud is always claiming a
 * price BETTER than was available, so a claim that pays no more than the best
 * covered book is accepted however far the market has since moved, and claiming
 * a worse price stays free. Replayed over those 248 legs the bound refuses none,
 * and it is tighter than the flat probability band on the longshots where
 * inflating a price actually pays.
 */
export function matchesBoardSelection(
  selection: OddsSelection,
  claim: BoardSelectionClaim,
): boolean {
  if (!sameOptionalText(selection.market, claim.market)) return false;
  if (!sameOptionalText(selection.side, claim.side)) return false;
  if (!sameOptionalText(selection.player, claim.player)) return false;
  if ((selection.line ?? null) !== (claim.line ?? null)) return false;
  if (
    selection.market === MMA_WINNING_METHOD &&
    (claim.selection !== selection.selection || claim.book !== selection.book)
  ) {
    return false;
  }
  if (!sameTeamTotalClub(selection, claim)) return false;

  return boardPriceIsPlausible({
    claimedAmerican: claim.oddsAmerican,
    availableAmerican: availableBoardPrices(selection),
  });
}

/**
 * Honest price for one book on a board selection, or null when that book has no line
 * (UI renders "—"; never substitutes another book's price).
 */
export function getOddsForBook(
  selection: Pick<OddsSelection, "bookPrices">,
  bookKey: string,
): number | null {
  const p = selection.bookPrices?.[bookKey];
  return typeof p === "number" ? p : null;
}

/** Prefer selected books' prices; if none, optionally fall back to the full set. */
export function preferredThenAll(
  byBook: Map<string, number>,
  preferred: readonly string[] | undefined,
  lastUpdateByBook?: Map<string, string>,
  opts?: { fallbackToAll?: boolean },
): {
  price: number;
  book: string;
  bookPrices: Record<string, number>;
  bookCapturedAt?: Record<string, string>;
  capturedAt?: string;
} | null {
  const preferredKeys = (preferred ?? []).filter(isBookKey);
  const preferredSet = new Set<string>(preferredKeys);
  const fallbackToAll = opts?.fallbackToAll !== false;
  const scopedEntries =
    preferredKeys.length > 0
      ? preferredKeys.flatMap((book) => {
          const price = byBook.get(book);
          return typeof price === "number" ? [[book, price] as const] : [];
        })
      : [...byBook.entries()];
  const bookPrices = Object.fromEntries(fallbackToAll ? byBook : scopedEntries);
  const bookCapturedAt =
    lastUpdateByBook && lastUpdateByBook.size > 0
      ? Object.fromEntries(
          fallbackToAll
            ? lastUpdateByBook
            : [...lastUpdateByBook].filter(([book]) => preferredSet.has(book)),
        )
      : undefined;
  if (byBook.size === 0) return null;

  let entries: { book: string; price: number }[] = [];
  if (preferredKeys.length > 0) {
    for (const k of preferredKeys) {
      const price = byBook.get(k);
      if (typeof price === "number") entries.push({ book: k, price });
    }
  }
  if (entries.length === 0 && fallbackToAll) {
    entries = [...byBook.entries()].map(([book, price]) => ({ book, price }));
  }
  if (entries.length === 0) return null;

  let best = entries[0]!;
  let bestImplied = impliedProbFromAmerican(best.price);
  for (const e of entries.slice(1)) {
    const implied = impliedProbFromAmerican(e.price);
    if (implied < bestImplied) {
      best = e;
      bestImplied = implied;
    }
  }
  const capturedAt = lastUpdateByBook?.get(best.book);
  return {
    price: best.price,
    book: best.book,
    bookPrices,
    ...(bookCapturedAt ? { bookCapturedAt } : {}),
    ...(capturedAt ? { capturedAt } : {}),
  };
}

/** Map a bookmaker team string onto SCL's canonical full name when we know it. */
export function canonicalGameSide(name: string, sport?: string): string {
  const trimmed = name.trim();
  if (!trimmed || !sport) return trimmed;
  return resolveKnownTeam(trimmed, sport)?.fullName ?? trimmed;
}

function bookPriceCount(selection: OddsSelection): number {
  const priced = Object.values(selection.bookPrices ?? {}).filter(
    (price) => typeof price === "number",
  ).length;
  return priced > 0 ? priced : 1;
}

/** Books that originally marked this rung featured, not every book that later priced it. */
function featuredWeight(selection: OddsSelection): number {
  if (!selection.featured) return 0;
  if (typeof selection.featuredBookCount === "number") {
    return selection.featuredBookCount;
  }
  return bookPriceCount(selection);
}

function unionSelectionPrices(
  cached: OddsSelection,
  fresh: OddsSelection,
  sport?: string,
): OddsSelection {
  const bookPrices = {
    ...(cached.bookPrices ?? {}),
    ...(fresh.bookPrices ?? {}),
  };
  if (
    typeof cached.oddsAmerican === "number" &&
    cached.book &&
    bookPrices[cached.book] == null
  ) {
    bookPrices[cached.book] = cached.oddsAmerican;
  }
  if (
    typeof fresh.oddsAmerican === "number" &&
    fresh.book &&
    bookPrices[fresh.book] == null
  ) {
    bookPrices[fresh.book] = fresh.oddsAmerican;
  }
  const bookCapturedAt = {
    ...(cached.bookCapturedAt ?? {}),
    ...(fresh.bookCapturedAt ?? {}),
  };
  const byBook = new Map(
    Object.entries(bookPrices).filter(
      (entry): entry is [string, number] => typeof entry[1] === "number",
    ),
  );
  const lastUpdate = new Map(
    Object.entries(bookCapturedAt).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
  const best = preferredThenAll(byBook, PICK_BOARD_BOOKS, lastUpdate, {
    fallbackToAll: true,
  });
  const side =
    cached.market === "Spread" || cached.market === "Moneyline"
      ? canonicalGameSide(fresh.side || cached.side, sport)
      : fresh.side;
  const line = fresh.line ?? cached.line;
  let selectionText = fresh.selection;
  let label = fresh.label;
  if (cached.market === "Spread" && line != null) {
    const signed = `${line > 0 ? "+" : ""}${line}`;
    selectionText = `${side} ${signed}`;
    label = `${side} ${signed}`;
  } else if (cached.market === "Moneyline") {
    selectionText = side;
    label = `${side} ML`;
  }
  const featuredBookCount = featuredWeight(cached) + featuredWeight(fresh);
  return {
    ...fresh,
    side,
    selection: selectionText,
    label,
    featured: Boolean(cached.featured || fresh.featured),
    ...(featuredBookCount > 0 ? { featuredBookCount } : {}),
    oddsAmerican: best?.price ?? fresh.oddsAmerican,
    book: best?.book ?? fresh.book,
    bookPrices,
    ...(Object.keys(bookCapturedAt).length > 0 ? { bookCapturedAt } : {}),
    ...(best?.capturedAt
      ? { oddsCapturedAt: best.capturedAt }
      : fresh.oddsCapturedAt
        ? { oddsCapturedAt: fresh.oddsCapturedAt }
        : cached.oddsCapturedAt
          ? { oddsCapturedAt: cached.oddsCapturedAt }
          : {}),
  };
}

function rewriteGameLineIdentity(
  selection: OddsSelection,
  sport?: string,
): OddsSelection {
  if (selection.market !== "Spread" && selection.market !== "Moneyline") {
    return selection;
  }
  const side = canonicalGameSide(selection.side, sport);
  if (side === selection.side) return selection;
  if (selection.market === "Moneyline") {
    return {
      ...selection,
      side,
      selection: side,
      label: `${side} ML`,
    };
  }
  const signed = `${(selection.line ?? 0) > 0 ? "+" : ""}${selection.line}`;
  return {
    ...selection,
    side,
    selection: `${side} ${signed}`,
    label: `${side} ${signed}`,
  };
}

function demoteExtraFeaturedGameLines(
  selections: readonly OddsSelection[],
): OddsSelection[] {
  const featured = new Map<string, OddsSelection[]>();
  for (const selection of selections) {
    if (
      !selection.featured ||
      (selection.market !== "Spread" && selection.market !== "Total") ||
      selection.line == null
    ) {
      continue;
    }
    const key = `${selection.market}|${selection.side}`;
    const rows = featured.get(key) ?? [];
    rows.push(selection);
    featured.set(key, rows);
  }
  const winners = new Set<OddsSelection>();
  for (const rows of featured.values()) {
    if (rows.length <= 1) continue;
    const winner = rows.reduce((best, row) => {
      const featuredBooks = featuredWeight(row);
      const bestFeaturedBooks = featuredWeight(best);
      if (featuredBooks !== bestFeaturedBooks) {
        return featuredBooks > bestFeaturedBooks ? row : best;
      }
      const books = bookPriceCount(row);
      const bestBooks = bookPriceCount(best);
      if (books !== bestBooks) {
        return books > bestBooks ? row : best;
      }
      const closeness = Math.abs((row.oddsAmerican ?? 0) + 110);
      const bestCloseness = Math.abs((best.oddsAmerican ?? 0) + 110);
      return closeness < bestCloseness ? row : best;
    });
    winners.add(winner);
  }
  if (winners.size === 0) return [...selections];
  return selections.map((selection) => {
    if (
      !selection.featured ||
      (selection.market !== "Spread" && selection.market !== "Total")
    ) {
      return selection;
    }
    const peers = featured.get(`${selection.market}|${selection.side}`);
    if (!peers || peers.length <= 1) return selection;
    const winner = peers.find((row) => winners.has(row));
    return winner === selection ? selection : { ...selection, featured: false };
  });
}

/**
 * One row per {market, side, line}: union per-book prices, canonical team
 * names, and a single featured spread/total per side.
 *
 * DraftKings files MLB alt run lines on the featured `spreads` key. Other
 * books use `alternate_spreads`. Without this, those DK rungs stay
 * `featured: true`, the expanded-board filter (which only publishes
 * `alternate_spreads`) drops them, and the DK tab greys out every alt chip.
 */
export function coalesceBoardSelections(
  selections: readonly OddsSelection[],
  sport?: string,
): OddsSelection[] {
  const merged = new Map<string, OddsSelection>();
  for (const selection of selections) {
    const rewritten = rewriteGameLineIdentity(selection, sport);
    const key = [
      rewritten.market.trim().toLowerCase(),
      rewritten.side.trim().toLowerCase(),
      rewritten.line ?? "",
      rewritten.player?.trim().toLowerCase() ?? "",
      isTeamTotalMarket(rewritten.market)
        ? rewritten.selection.trim().toLowerCase()
        : "",
    ].join("|");
    const prev = merged.get(key);
    merged.set(
      key,
      prev ? unionSelectionPrices(prev, rewritten, sport) : rewritten,
    );
  }
  return demoteExtraFeaturedGameLines([...merged.values()]);
}

/** Normalized matchup key for board dedupe (sport + home + away + commence). */
export function oddsEventMatchupKey(
  event: Pick<OddsEvent, "sport" | "home" | "away" | "commenceTime">,
): string {
  return [
    event.sport.trim().toLowerCase(),
    event.away.trim().toLowerCase(),
    event.home.trim().toLowerCase(),
    event.commenceTime.trim(),
  ].join("|");
}

/**
 * Whether a fresh provider response has replaced a retained last-good event.
 *
 * The last-good merge keeps every future event a refresh omitted, keyed by
 * provider id, so a partial response cannot empty the board. When the provider
 * reschedules a game it can also reissue its id: on Oct 1 Phillies @ Braves
 * moved from 2:00 PM to 8:11 PM ET under a new id, and the board showed both
 * rows until the old start time passed. A capper could pick the ghost, and its
 * id no longer matched anything the provider would grade.
 *
 * So the fresh response is authoritative for a matchup's slate day: a retained
 * row whose teams appear in it on the same ET day is dropped. A doubleheader
 * whose first game the provider omits loses that row until the next refresh,
 * which is the safer failure than a game that is not happening.
 *
 * Two more rules cover games that will never be played. Books price playoff
 * matchups before the teams are known, then drop the losers. Indiana @ Georgia
 * stayed on the board for two weeks that way, next to the real BYU @ Georgia.
 * A retained row is dropped when the fresh response has one of its teams
 * playing someone else at a time that rules it out, or when no book has
 * repriced it for {@link RETAINED_EVENT_MAX_AGE_MS}.
 */
export function isSupersededByFresh(
  fresh: readonly OddsEvent[],
  now = new Date(),
): (retained: OddsEvent) => boolean {
  const freshIds = new Set(fresh.map((event) => event.id));
  const freshSlate = new Set<string>();
  for (const event of fresh) {
    const key = slateMatchupKey(event);
    if (key) freshSlate.add(key);
  }
  return (retained) => {
    if (freshIds.has(retained.id)) return true;
    const key = slateMatchupKey(retained);
    if (key != null && freshSlate.has(key)) return true;
    if (fresh.some((event) => cannotBothBePlayed(event, retained))) return true;
    const priced = eventBoardFreshness(retained);
    return (
      Number.isFinite(priced) &&
      now.getTime() - priced > RETAINED_EVENT_MAX_AGE_MS
    );
  };
}

/**
 * How long a game the provider stopped listing may stay on the board. Long
 * enough to ride out a day of partial responses, short enough that a cancelled
 * or hypothetical game cannot be picked at an old price.
 */
export const RETAINED_EVENT_MAX_AGE_MS = 48 * 60 * 60 * 1000;

/** Football teams do not play twice inside three days. */
const FOOTBALL_MIN_GAP_MS = 3 * 24 * 60 * 60 * 1000;
const FOOTBALL_SPORTS = new Set(["NFL", "NCAAF"]);

function eventTeams(event: OddsEvent): string[] {
  return [event.home, event.away].map((name) => name.trim().toLowerCase());
}

/**
 * Two rows that share a team but not an opponent, too close together for both
 * to happen. A doubleheader is the same matchup twice, so it never conflicts.
 * Tennis is left out: a rain-delayed player can play two opponents in a day.
 */
function cannotBothBePlayed(a: OddsEvent, b: OddsEvent): boolean {
  const sport = a.sport.trim().toUpperCase();
  if (sport !== b.sport.trim().toUpperCase() || sport === "TENNIS")
    return false;
  const other = eventTeams(b);
  const shared = eventTeams(a).filter((name) => other.includes(name)).length;
  if (shared !== 1) return false;
  const first = Date.parse(a.commenceTime);
  const second = Date.parse(b.commenceTime);
  if (!Number.isFinite(first) || !Number.isFinite(second)) return false;
  return FOOTBALL_SPORTS.has(sport)
    ? Math.abs(first - second) < FOOTBALL_MIN_GAP_MS
    : etYmd(new Date(first)) === etYmd(new Date(second));
}

function eventBookCount(event: OddsEvent): number {
  return new Set(
    event.selections.flatMap((row) => Object.keys(row.bookPrices ?? {})),
  ).size;
}

/**
 * Remove matchups that depend on a game not yet played.
 *
 * Before a playoff round is set, a feed lists every possible pairing for the
 * next one. Only one can happen, and a pick on any other could never be graded.
 * A real game is priced by more books than a hypothetical one, so the row with
 * the most books stays. On a tie nothing tells them apart and all of them wait.
 */
export function dropUnconfirmedMatchups(events: OddsEvent[]): OddsEvent[] {
  // Indexed by team: this runs on every board read, and comparing all pairs of
  // a 200-game Saturday cost 20ms each time.
  const byTeam = new Map<string, OddsEvent[]>();
  for (const event of events) {
    for (const team of eventTeams(event)) {
      const rows = byTeam.get(team);
      if (rows) rows.push(event);
      else byTeam.set(team, [event]);
    }
  }
  return events.filter(
    (event) =>
      !eventTeams(event).some((team) =>
        byTeam
          .get(team)
          ?.some(
            (rival) =>
              rival !== event &&
              cannotBothBePlayed(event, rival) &&
              eventBookCount(rival) >= eventBookCount(event),
          ),
      ),
  );
}

function slateMatchupKey(
  event: Pick<OddsEvent, "sport" | "home" | "away" | "commenceTime">,
): string | null {
  const kickoff = Date.parse(event.commenceTime);
  if (!Number.isFinite(kickoff)) return null;
  return [
    event.sport.trim().toLowerCase(),
    event.away.trim().toLowerCase(),
    event.home.trim().toLowerCase(),
    etYmd(new Date(kickoff)),
  ].join("|");
}

function eventBoardCompleteness(event: OddsEvent): number {
  let bookSlots = 0;
  for (const s of event.selections) {
    bookSlots += Object.keys(s.bookPrices ?? {}).length;
  }
  return bookSlots * 1_000 + event.selections.length;
}

function eventBoardFreshness(event: OddsEvent): number {
  let freshest = Number.NEGATIVE_INFINITY;
  for (const selection of event.selections) {
    const capturedAt = [
      selection.oddsCapturedAt,
      ...Object.values(selection.bookCapturedAt ?? {}),
    ];
    for (const value of capturedAt) {
      if (!value) continue;
      const timestamp = Date.parse(value);
      if (Number.isFinite(timestamp)) freshest = Math.max(freshest, timestamp);
    }
  }
  return freshest;
}

/**
 * Collapse duplicate feed rows for the same matchup into one event.
 * Prefers the most-complete row, then the freshest row, then the later feed row.
 */
/**
 * How many upcoming events a surface board may keep after the provider call.
 *
 * The Odds API bills the sport-level odds endpoint per market per region, not
 * per event, so this cap does not save credits — it only drops games we already
 * paid for. Sixty was enough for NFL and a few MLB days, and it silently threw
 * away the back half of a Saturday NCAAF card (often 60+ games in one day,
 * plus Friday night) so DraftKings lines for those games never reached the
 * picker or the expanded pass, which iterates this same cached slate.
 */
export const SURFACE_BOARD_EVENT_LIMIT = 200;

/**
 * Kickoff order, soonest first.
 *
 * The board is capped at {@link SURFACE_BOARD_EVENT_LIMIT} events, so ordering
 * decides what a capper can actually bet. Sorting must happen before that cap:
 * a merged slate appends preseason after a regular season that already fills
 * the slots, and slicing an unsorted list drops the games starting tonight in
 * favour of games weeks out. Unparseable times sort last rather than scrambling
 * the slate.
 */
export function sortByKickoff(events: readonly OddsEvent[]): OddsEvent[] {
  return [...events].sort((a, b) => {
    const at = Date.parse(a.commenceTime);
    const bt = Date.parse(b.commenceTime);
    if (Number.isNaN(at)) return Number.isNaN(bt) ? 0 : 1;
    if (Number.isNaN(bt)) return -1;
    return at - bt;
  });
}

export function dedupeOddsEvents(events: readonly OddsEvent[]): OddsEvent[] {
  const bestByKey = new Map<string, OddsEvent>();
  const order: string[] = [];
  for (const event of events) {
    const key = oddsEventMatchupKey(event);
    const prev = bestByKey.get(key);
    if (!prev) {
      bestByKey.set(key, event);
      order.push(key);
      continue;
    }
    const completeness = eventBoardCompleteness(event);
    const previousCompleteness = eventBoardCompleteness(prev);
    if (
      completeness > previousCompleteness ||
      (completeness === previousCompleteness &&
        eventBoardFreshness(event) >= eventBoardFreshness(prev))
    ) {
      bestByKey.set(key, event);
    }
  }
  return order.map((key) => bestByKey.get(key)!);
}

const BOARD_MARKETS: Record<string, "Moneyline" | "Spread" | "Total"> = {
  h2h: "Moneyline",
  spreads: "Spread",
  alternate_spreads: "Spread",
  totals: "Total",
  alternate_totals: "Total",
};

const TEAM_TOTAL_KEY_SET = new Set<string>(TEAM_TOTAL_MARKET_KEYS);

const MARKET_SORT = { Moneyline: 0, Spread: 1, Total: 2 } as const;
/** A team total is a game line — it belongs with them, ahead of period lines. */
const TEAM_TOTAL_RANK = 3;
/** Double Chance / Draw No Bet are full-match soccer lines; they sort with the game block. */
const DOUBLE_CHANCE_RANK = 4;
const BTTS_RANK = 4.5;
/** Period lines sit between the full-game block and props. */
const PERIOD_RANK = 5;
const PROP_RANK = 10;
const FEATURED_KEYS = new Set(["h2h", "spreads", "totals"]);

type BoardGroup = {
  market: string;
  side: string;
  line?: number;
  player?: string;
  /**
   * Which club a team total prices. Separate from `player` on purpose: `player`
   * is what routes a selection into the player-prop bucket (grouped by name,
   * headshot, "no player → discard"), and a team total is a game line. Reusing
   * it would file team totals under player props — the same misfiling that hid
   * F3/F5/F7 entirely.
   */
  team?: string;
  featured: boolean;
  featuredBooks: Set<string>;
  byBook: Map<string, number>;
  lastUpdateByBook: Map<string, string>;
};

function marketRank(market: string): number {
  const full = MARKET_SORT[market as keyof typeof MARKET_SORT];
  if (full !== undefined) return full;
  // Before the period check, and before the prop fallthrough: a team total is a
  // game line, and landing in PROP_RANK would sort it among player props.
  if (isTeamTotalMarket(market)) return TEAM_TOTAL_RANK;
  if (isDoubleChanceMarket(market) || isDrawNoBetMarket(market)) {
    return DOUBLE_CHANCE_RANK;
  }
  if (isBttsMarket(market)) return BTTS_RANK;
  // Leads the half block: it is the half's result, and it has no kind for the
  // ranking below to read.
  if (isFirstHalfResultMarket(market)) return PERIOD_RANK;
  const period = parsePeriodMarket(market);
  if (!period) return PROP_RANK;
  // F3 before F5 before F7, moneyline/spread/total within each.
  const kindRank =
    period.kind === "moneyline" ? 0 : period.kind === "spread" ? 1 : 2;
  return PERIOD_RANK + period.innings / 10 + kindRank / 100;
}

/**
 * Flatten a per-event odds payload into board selections with per-book attribution.
 * Displayed price = best among the pick-form five unless `opts.books` is set.
 * Pure.
 */
export function normalizeEventBoard(
  event: RawEventOdds,
  opts?: OddsBoardOpts,
): OddsSelection[] {
  const groups = new Map<string, BoardGroup>();
  const { preferred, fallbackToAll } = resolveBoardBooks(
    opts?.books,
    opts?.sport,
  );

  const add = (
    key: string,
    seed: () => Omit<
      BoardGroup,
      "byBook" | "lastUpdateByBook" | "featuredBooks"
    >,
    bookKey: string | undefined,
    price: number,
    featured: boolean,
    lastUpdate?: string,
  ) => {
    let g = groups.get(key);
    if (!g) {
      g = {
        ...seed(),
        byBook: new Map(),
        lastUpdateByBook: new Map(),
        featuredBooks: new Set(),
      };
      groups.set(key, g);
    }
    if (featured) {
      g.featured = true;
      if (bookKey) g.featuredBooks.add(bookKey);
    }
    const bk = bookKey ?? "";
    const prev = g.byBook.get(bk);
    if (
      prev === undefined ||
      impliedProbFromAmerican(price) < impliedProbFromAmerican(prev)
    ) {
      g.byBook.set(bk, price);
      if (lastUpdate) g.lastUpdateByBook.set(bk, lastUpdate);
    }
  };

  for (const bm of event.bookmakers ?? []) {
    const bookKey = bm.key?.trim() || undefined;
    const lastUpdate =
      typeof bm.last_update === "string" ? bm.last_update : undefined;
    for (const m of bm.markets ?? []) {
      const gameMarket = BOARD_MARKETS[m.key];
      const periodLabel = PERIOD_MARKET_LABEL[m.key];
      const isTeamTotal = TEAM_TOTAL_KEY_SET.has(m.key);
      const isDoubleChance = m.key === DOUBLE_CHANCE_MARKET_KEY;
      const isBtts = m.key === BTTS_MARKET_KEY;
      // Draw No Bet and the 1st Half Result are named-outcome soccer markets:
      // no line, and the outcome name (a club, or "Draw") IS the bet.
      const namedOutcomeLabel =
        m.key === DRAW_NO_BET_MARKET_KEY
          ? DRAW_NO_BET_LABEL
          : m.key === FIRST_HALF_RESULT_MARKET_KEY
            ? FIRST_HALF_RESULT_LABEL
            : undefined;
      // Only consulted when nothing above claimed the key. Team totals carry a
      // `description` exactly like a player prop does, so without this check
      // first they would look like props whose "player" is a club.
      const propLabel =
        isTeamTotal || isDoubleChance || isBtts || namedOutcomeLabel
          ? undefined
          : propMarketLabel(m.key);
      if (
        !gameMarket &&
        !periodLabel &&
        !isTeamTotal &&
        !isDoubleChance &&
        !namedOutcomeLabel &&
        !isBtts &&
        !propLabel
      ) {
        continue;
      }
      const isFeatured = FEATURED_KEYS.has(m.key);
      for (const o of m.outcomes ?? []) {
        if (typeof o.price !== "number") continue;
        const price = Math.round(o.price);
        const line = typeof o.point === "number" ? o.point : undefined;
        if (periodLabel) {
          // Spread/total segments need a line; the moneyline segment has none.
          // A 3-way book prices "Draw" here too — kept, since a tie is a real
          // first-N-innings result and grading settles it explicitly.
          const kind = parsePeriodMarket(periodLabel)?.kind;
          if (kind !== "moneyline" && line === undefined) continue;
          add(
            `q|${periodLabel}|${o.name.toLowerCase()}|${line ?? ""}`,
            () => ({
              market: periodLabel,
              side: o.name,
              line,
              featured: false,
            }),
            bookKey,
            price,
            false,
            lastUpdate,
          );
        } else if (gameMarket) {
          if (gameMarket !== "Moneyline" && line === undefined) continue;
          const side = canonicalGameSide(o.name, opts?.sport);
          add(
            `g|${gameMarket}|${side.toLowerCase()}|${line ?? ""}`,
            () => ({
              market: gameMarket,
              side,
              line,
              featured: false,
            }),
            bookKey,
            price,
            isFeatured,
            lastUpdate,
          );
        } else if (namedOutcomeLabel) {
          // Kept as the provider writes it: verification and the closing-line
          // capture match `side` against the raw outcome name.
          const outcome = o.name.trim();
          if (!outcome) continue;
          add(
            `no|${namedOutcomeLabel}|${outcome.toLowerCase()}`,
            () => ({
              market: namedOutcomeLabel,
              side: outcome,
              featured: false,
            }),
            bookKey,
            price,
            false,
            lastUpdate,
          );
        } else if (isDoubleChance) {
          // Three outcomes, no line and no description: the provider names them
          // "Crystal Palace or Draw" / "Crystal Palace or Manchester City", and
          // that name IS the bet.
          const outcome = o.name.trim();
          if (!outcome) continue;
          add(
            `dc|${outcome.toLowerCase()}`,
            () => ({
              market: DOUBLE_CHANCE_LABEL,
              side: outcome,
              featured: false,
            }),
            bookKey,
            price,
            false,
            lastUpdate,
          );
        } else if (isBtts) {
          // "Yes" / "No" only. Anything else is not this market's shape, and a
          // row with an unknown side could never grade.
          const side = parseBttsSelection(o.name);
          if (!side) continue;
          add(
            `btts|${side.toLowerCase()}`,
            () => ({
              market: BTTS_LABEL,
              side,
              featured: false,
            }),
            bookKey,
            price,
            false,
            lastUpdate,
          );
        } else if (isTeamTotal) {
          // `description` names the club; without it the row is "Over 4.5" with
          // no side attached, which is ambiguous between the two teams and
          // worse than showing nothing.
          const team = (o.description ?? "").trim();
          if (!team || line === undefined) continue;
          add(
            `tt|${team.toLowerCase()}|${o.name.toLowerCase()}|${line}`,
            () => ({
              market: TEAM_TOTAL_LABEL,
              side: o.name,
              line,
              team,
              featured: false,
            }),
            bookKey,
            price,
            false,
            lastUpdate,
          );
        } else {
          if (!propLabel) continue;
          const player = (o.description ?? "").trim();
          const isLineless = isLinelessPropMarketKey(m.key);
          if (!player || (!isLineless && line === undefined)) continue;
          add(
            `p|${propLabel}|${player.toLowerCase()}|${o.name.toLowerCase()}|${line ?? ""}`,
            () => ({
              market: propLabel,
              side: o.name,
              line,
              player,
              featured: false,
            }),
            bookKey,
            price,
            false,
            lastUpdate,
          );
        }
      }
    }
  }

  const selections: OddsSelection[] = [];
  for (const g of groups.values()) {
    const best = preferredThenAll(g.byBook, preferred, g.lastUpdateByBook, {
      fallbackToAll,
    });
    if (!best) continue;
    const book = best.book || undefined;
    const oddsCapturedAt = best.capturedAt;
    if (g.team && g.line != null) {
      const text = teamTotalSelectionText(g.team, g.side, g.line);
      selections.push({
        label: text,
        market: g.market,
        selection: text,
        side: g.side,
        line: g.line,
        featured: false,
        oddsAmerican: best.price,
        book,
        bookPrices: best.bookPrices,
        ...(best.bookCapturedAt ? { bookCapturedAt: best.bookCapturedAt } : {}),
        ...(oddsCapturedAt ? { oddsCapturedAt } : {}),
      });
      continue;
    }
    if (isFirstHalfResultMarket(g.market) || isDrawNoBetMarket(g.market)) {
      // Ahead of the period branch: "1st Half Result" parses as a half with no
      // kind, which that branch would write up as "Arsenal (H1 Total)".
      const text = isDrawNoBetMarket(g.market)
        ? `${g.side} (DNB)`
        : `${g.side} (${segmentShortLabel(g.market)})`;
      selections.push({
        label: text,
        market: g.market,
        selection: text,
        side: g.side,
        featured: false,
        oddsAmerican: best.price,
        book,
        bookPrices: best.bookPrices,
        ...(best.bookCapturedAt ? { bookCapturedAt: best.bookCapturedAt } : {}),
        ...(oddsCapturedAt ? { oddsCapturedAt } : {}),
      });
      continue;
    }
    const period = g.player ? null : parsePeriodMarket(g.market);
    if (period) {
      // Selection text carries the segment as well as the market label, so the
      // record still reads as a period pick anywhere only the selection shows.
      const short = segmentShortLabel(g.market);
      const signed =
        g.line == null
          ? ""
          : period.kind === "spread"
            ? ` ${g.line > 0 ? "+" : ""}${g.line}`
            : ` ${g.line}`;
      const text = `${g.side}${signed} (${short})`;
      selections.push({
        label: text,
        market: g.market,
        selection: text,
        side: g.side,
        line: g.line,
        featured: false,
        oddsAmerican: best.price,
        book,
        bookPrices: best.bookPrices,
        ...(best.bookCapturedAt ? { bookCapturedAt: best.bookCapturedAt } : {}),
        ...(oddsCapturedAt ? { oddsCapturedAt } : {}),
      });
    } else if (g.player) {
      const text =
        g.line == null
          ? `${g.player} ${g.market}`
          : `${g.player} ${g.side} ${g.line}`;
      selections.push({
        label: text,
        market: g.market,
        selection: text,
        side: g.side,
        line: g.line,
        player: g.player,
        oddsAmerican: best.price,
        book,
        bookPrices: best.bookPrices,
        ...(best.bookCapturedAt ? { bookCapturedAt: best.bookCapturedAt } : {}),
        ...(oddsCapturedAt ? { oddsCapturedAt } : {}),
      });
    } else if (isDoubleChanceMarket(g.market)) {
      // Explicit, and ahead of the game-line chain: the final `else` below
      // emits a Total, so a market with no branch of its own would be stored as
      // a totals pick with no line — invisible on the board and ungradable.
      selections.push({
        label: g.side,
        market: DOUBLE_CHANCE_LABEL,
        selection: g.side,
        side: g.side,
        featured: false,
        oddsAmerican: best.price,
        book,
        bookPrices: best.bookPrices,
        ...(best.bookCapturedAt ? { bookCapturedAt: best.bookCapturedAt } : {}),
        ...(oddsCapturedAt ? { oddsCapturedAt } : {}),
      });
    } else if (isBttsMarket(g.market)) {
      // Same reason as Double Chance: without its own branch it would be
      // emitted as a lineless Total.
      const text = bttsSelectionText(g.side === "Yes" ? "Yes" : "No");
      selections.push({
        label: text,
        market: BTTS_LABEL,
        selection: text,
        side: g.side,
        featured: false,
        oddsAmerican: best.price,
        book,
        bookPrices: best.bookPrices,
        ...(best.bookCapturedAt ? { bookCapturedAt: best.bookCapturedAt } : {}),
        ...(oddsCapturedAt ? { oddsCapturedAt } : {}),
      });
    } else if (g.market === "Moneyline") {
      selections.push({
        label: `${g.side} ML`,
        market: "Moneyline",
        selection: g.side,
        side: g.side,
        featured: true,
        oddsAmerican: best.price,
        book,
        bookPrices: best.bookPrices,
        ...(best.bookCapturedAt ? { bookCapturedAt: best.bookCapturedAt } : {}),
        ...(oddsCapturedAt ? { oddsCapturedAt } : {}),
      });
    } else if (g.market === "Spread") {
      const signed = `${(g.line ?? 0) > 0 ? "+" : ""}${g.line}`;
      selections.push({
        label: `${g.side} ${signed}`,
        market: "Spread",
        selection: `${g.side} ${signed}`,
        side: g.side,
        line: g.line,
        featured: g.featured,
        ...(g.featured && g.featuredBooks.size > 0
          ? { featuredBookCount: g.featuredBooks.size }
          : {}),
        oddsAmerican: best.price,
        book,
        bookPrices: best.bookPrices,
        ...(best.bookCapturedAt ? { bookCapturedAt: best.bookCapturedAt } : {}),
        ...(oddsCapturedAt ? { oddsCapturedAt } : {}),
      });
    } else {
      selections.push({
        label: `${g.side} ${g.line}`,
        market: "Total",
        selection: `${g.side} ${g.line}`,
        side: g.side,
        line: g.line,
        featured: g.featured,
        ...(g.featured && g.featuredBooks.size > 0
          ? { featuredBookCount: g.featuredBooks.size }
          : {}),
        oddsAmerican: best.price,
        book,
        bookPrices: best.bookPrices,
        ...(best.bookCapturedAt ? { bookCapturedAt: best.bookCapturedAt } : {}),
        ...(oddsCapturedAt ? { oddsCapturedAt } : {}),
      });
    }
  }

  return coalesceBoardSelections(selections, opts?.sport).sort((a, b) => {
    const ra = marketRank(a.market);
    const rb = marketRank(b.market);
    if (ra !== rb) return ra - rb;
    if (a.market !== b.market) return a.market.localeCompare(b.market);
    const pa = a.player ?? "";
    const pb = b.player ?? "";
    if (pa !== pb) return pa.localeCompare(pb);
    if (a.side !== b.side) return a.side.localeCompare(b.side);
    return (a.line ?? 0) - (b.line ?? 0);
  });
}

type RawUpcoming = {
  id: string;
  commence_time: string;
  home_team: string;
  away_team: string;
  bookmakers?: {
    key?: string;
    last_update?: string;
    markets?: {
      key: string;
      outcomes: {
        name: string;
        price: number;
        point?: number;
        /** Club for a team total; player for a prop. */
        description?: string;
      }[];
    }[];
  }[];
};

/** Featured moneyline / spread / total rows for the upcoming slate. Pure. */
export function normalizeUpcomingEvent(
  sclSport: string,
  event: RawUpcoming,
  preferredBooks?: readonly string[],
  league?: string,
): OddsEvent {
  const { preferred, fallbackToAll } = resolveBoardBooks(
    preferredBooks,
    sclSport,
  );
  const groups = new Map<
    string,
    {
      market: "Moneyline" | "Spread" | "Total";
      side: string;
      line?: number;
      byBook: Map<string, number>;
      lastUpdateByBook: Map<string, string>;
    }
  >();

  const touch = (
    id: string,
    seed: {
      market: "Moneyline" | "Spread" | "Total";
      side: string;
      line?: number;
    },
    bookKey: string | undefined,
    price: number,
    lastUpdate?: string,
  ) => {
    let g = groups.get(id);
    if (!g) {
      g = { ...seed, byBook: new Map(), lastUpdateByBook: new Map() };
      groups.set(id, g);
    }
    const bk = bookKey ?? "";
    const prev = g.byBook.get(bk);
    if (
      prev === undefined ||
      impliedProbFromAmerican(price) < impliedProbFromAmerican(prev)
    ) {
      g.byBook.set(bk, price);
      if (lastUpdate) g.lastUpdateByBook.set(bk, lastUpdate);
    }
  };

  for (const bm of event.bookmakers ?? []) {
    const bookKey = bm.key?.trim() || undefined;
    const lastUpdate =
      typeof bm.last_update === "string" ? bm.last_update : undefined;
    for (const m of bm.markets ?? []) {
      for (const o of m.outcomes ?? []) {
        if (typeof o.price !== "number") continue;
        const price = Math.round(o.price);
        if (m.key === "h2h") {
          const side = canonicalGameSide(o.name, sclSport);
          touch(
            `ml|${side.toLowerCase()}`,
            { market: "Moneyline", side },
            bookKey,
            price,
            lastUpdate,
          );
        } else if (m.key === "spreads" && typeof o.point === "number") {
          const side = canonicalGameSide(o.name, sclSport);
          touch(
            `sp|${side.toLowerCase()}|${o.point}`,
            { market: "Spread", side, line: o.point },
            bookKey,
            price,
            lastUpdate,
          );
        } else if (m.key === "totals" && typeof o.point === "number") {
          touch(
            `tot|${o.name.toLowerCase()}|${o.point}`,
            { market: "Total", side: o.name, line: o.point },
            bookKey,
            price,
            lastUpdate,
          );
        }
      }
    }
  }

  const selections: OddsSelection[] = [];
  for (const g of groups.values()) {
    const best = preferredThenAll(g.byBook, preferred, g.lastUpdateByBook, {
      fallbackToAll,
    });
    if (!best) continue;
    const book = best.book || undefined;
    const oddsCapturedAt = best.capturedAt;
    if (g.market === "Moneyline") {
      selections.push({
        label: `${g.side} ML`,
        market: "Moneyline",
        selection: g.side,
        side: g.side,
        featured: true,
        oddsAmerican: best.price,
        book,
        bookPrices: best.bookPrices,
        ...(best.bookCapturedAt ? { bookCapturedAt: best.bookCapturedAt } : {}),
        ...(oddsCapturedAt ? { oddsCapturedAt } : {}),
      });
    } else if (g.market === "Spread") {
      const signed = `${(g.line ?? 0) > 0 ? "+" : ""}${g.line}`;
      selections.push({
        label: `${g.side} ${signed}`,
        market: "Spread",
        selection: `${g.side} ${signed}`,
        side: g.side,
        line: g.line,
        featured: true,
        featuredBookCount: g.byBook.size,
        oddsAmerican: best.price,
        book,
        bookPrices: best.bookPrices,
        ...(best.bookCapturedAt ? { bookCapturedAt: best.bookCapturedAt } : {}),
        ...(oddsCapturedAt ? { oddsCapturedAt } : {}),
      });
    } else {
      selections.push({
        label: `${g.side} ${g.line}`,
        market: "Total",
        selection: `${g.side} ${g.line}`,
        side: g.side,
        line: g.line,
        featured: true,
        featuredBookCount: g.byBook.size,
        oddsAmerican: best.price,
        book,
        bookPrices: best.bookPrices,
        ...(best.bookCapturedAt ? { bookCapturedAt: best.bookCapturedAt } : {}),
        ...(oddsCapturedAt ? { oddsCapturedAt } : {}),
      });
    }
  }

  return {
    id: event.id,
    sport: sclSport,
    league,
    commenceTime: event.commence_time,
    home: event.home_team,
    away: event.away_team,
    selections,
  };
}
