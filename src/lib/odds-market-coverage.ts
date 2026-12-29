import type { OddsEvent, OddsSelection } from "@/lib/odds-board";
import { parsePeriodMarket } from "@/lib/period-markets";
import {
  expandedBoardMarkets,
  PRIMARY_MLB_PROP_MARKETS,
  PRIMARY_NFL_PROP_MARKETS,
  PROP_MARKET_LABEL,
  propMarketLabel,
} from "@/lib/odds-verify";
import {
  isDoubleChanceMarket,
  isDrawNoBetMarket,
  isFirstHalfResultMarket,
} from "@/lib/soccer-markets";
import {
  ALTERNATE_TEAM_TOTAL_MARKET_KEY,
  isTeamTotalMarket,
  MIN_TEAM_TOTAL_LADDER_LINES,
  parseTeamTotalSelection,
  TEAM_TOTAL_MARKET_KEYS,
} from "@/lib/team-total-markets";

/**
 * Does this sport's expanded board actually ask for team totals?
 *
 * Derived from the request list rather than a second hardcoded sport set, so a
 * sport that gains or loses team totals cannot end up with a coverage rule that
 * disagrees with what is fetched.
 */
function requestedMarketsForSport(
  sport: string,
  wantedMarkets?: readonly string[],
): string[] {
  return wantedMarkets?.length
    ? [...wantedMarkets]
    : expandedBoardMarkets(sport);
}

function requestsTeamTotals(markets: readonly string[]): boolean {
  return TEAM_TOTAL_MARKET_KEYS.some((key) => markets.includes(key));
}

const PROP_LABELS = new Set(
  Object.values(PROP_MARKET_LABEL).map((label) => label.toLowerCase()),
);
/** Gap labels the team-total rule writes, and the top-up keys off. */
export const TEAM_TOTALS_GAP = "team totals";
export const ALTERNATE_TEAM_TOTALS_GAP = "alternate team totals";
export const DRAFTKINGS_ALTERNATE_SPREADS_GAP = "DraftKings alternate spreads";
export const DRAFTKINGS_ALTERNATE_TOTALS_GAP = "DraftKings alternate totals";
/** Gap label for half lines the board asked for but does not carry. */
export const HALVES_GAP = "halves";

function requestsHalves(markets: readonly string[]): boolean {
  return markets.some((key) => /_h[12]$/.test(key));
}

function requestsPlayerProps(markets: readonly string[]): boolean {
  return markets.some(
    (key) =>
      key.startsWith("player_") ||
      key.startsWith("pitcher_") ||
      key.startsWith("batter_"),
  );
}

export type EventMarketCoverage = {
  eventId: string;
  sport: string;
  league?: string;
  matchup: string;
  commenceTime: string;
  source: string;
  stale: boolean;
  selectionCount: number;
  props: number;
  propMarkets: string[];
  alternateGameLines: number;
  alternateSpreads: number;
  alternateTotals: number;
  teamTotals: number;
  /** Distinct team-total LINES. The featured market yields at most one per
   *  club, so anything above that is the alternate ladder. */
  teamTotalLines: number;
  /** Clubs carrying their OWN ladder — at least
   *  {@link MIN_TEAM_TOTAL_LADDER_LINES} distinct lines. A game is covered only
   *  when both clubs do. */
  teamTotalLadderClubs: number;
  /** Soccer only — the three Double Chance combinations. */
  doubleChance: number;
  f3: number;
  f5: number;
  f7: number;
  halves: number;
  cacheCovered: boolean;
  fullyCovered: boolean;
  missing: string[];
};

export function summarizeEventMarketCoverage(
  event: OddsEvent,
  selections: readonly OddsSelection[],
  source: string,
  stale: boolean,
  wantedMarkets?: readonly string[],
): EventMarketCoverage {
  const sport = event.sport.toUpperCase();
  const wanted = requestedMarketsForSport(sport, wantedMarkets);
  let props = 0;
  const propMarkets = new Set<string>();
  let alternateGameLines = 0;
  let alternateSpreads = 0;
  let alternateTotals = 0;
  let draftKingsAlternateSpreads = 0;
  let draftKingsAlternateTotals = 0;
  let draftKingsSelections = 0;
  let teamTotals = 0;
  const teamTotalLines = new Set<number>();
  const teamTotalLinesByClub = new Map<string, Set<number>>();
  let doubleChance = 0;
  let soccerExtras = 0;
  let f3 = 0;
  let f5 = 0;
  let f7 = 0;
  let halves = 0;

  for (const selection of selections) {
    const hasDraftKings = typeof selection.bookPrices?.draftkings === "number";
    if (hasDraftKings) draftKingsSelections++;
    const period = parsePeriodMarket(selection.market);
    if (
      selection.player ||
      PROP_LABELS.has(selection.market.trim().toLowerCase())
    ) {
      props++;
      propMarkets.add(selection.market);
    }
    if (
      !period &&
      selection.featured === false &&
      (selection.market === "Spread" || selection.market === "Total")
    ) {
      alternateGameLines++;
      if (selection.market === "Spread") alternateSpreads++;
      if (selection.market === "Total") alternateTotals++;
      if (selection.market === "Spread" && hasDraftKings) {
        draftKingsAlternateSpreads++;
      }
      if (selection.market === "Total" && hasDraftKings) {
        draftKingsAlternateTotals++;
      }
    }
    if (isTeamTotalMarket(selection.market)) {
      teamTotals++;
      if (typeof selection.line === "number") {
        teamTotalLines.add(selection.line);
        const club = parseTeamTotalSelection(selection.selection)?.team;
        if (club) {
          const key = club.toLowerCase();
          const lines = teamTotalLinesByClub.get(key) ?? new Set<number>();
          lines.add(selection.line);
          teamTotalLinesByClub.set(key, lines);
        }
      }
    }
    if (isDoubleChanceMarket(selection.market)) doubleChance++;
    if (
      isDrawNoBetMarket(selection.market) ||
      isFirstHalfResultMarket(selection.market)
    ) {
      soccerExtras++;
    }
    if (period?.innings === 3) f3++;
    if (period?.innings === 5) f5++;
    if (period?.innings === 7) f7++;
    if (period?.innings === 0) halves++;
  }

  const missing: string[] = [];
  if (selections.length === 0) missing.push("expanded board");
  if (sport === "TENNIS") {
    // Tennis often has a single featured game spread/total (Bovada) and no
    // alternate ladder. Requiring featured:false rows made skipPopulated
    // refetch every match forever while the main lines were already cached.
    if (!selections.some((row) => row.market === "Spread")) {
      missing.push("spreads");
    }
    if (!selections.some((row) => row.market === "Total")) {
      missing.push("totals");
    }
  } else if (sport === "SOCCER") {
    // Soccer's expanded call asks only for its extras (Double Chance, BTTS,
    // Draw No Bet, 1st Half Result and totals), so an alternate-ladder rule
    // here would mark every fixture incomplete forever and make
    // `skipPopulated` re-bill the whole slate on every run. Books do not all
    // price every extra — BTTS and the half markets are often skipped on
    // smaller competitions — so any one of them counts as a populated board.
    if (doubleChance + soccerExtras + halves === 0) {
      missing.push("soccer markets");
    }
  } else {
    // Only demand markets this sport's expanded board actually fetches.
    // NCAAF asks for alternate spreads/totals and nothing else; requiring
    // halves and player props (which live on other football sports) made every
    // NCAAF board look incomplete forever. NFL's owner-toggled game ladder
    // is the same rule: do not chase alt lines or team totals unless asked.
    if (wanted.includes("alternate_spreads") && alternateSpreads === 0) {
      missing.push("alternate spreads");
    }
    if (wanted.includes("alternate_totals") && alternateTotals === 0) {
      missing.push("alternate totals");
    }
    // DraftKings publishes MLB/NCAAF alternate rungs under the featured
    // spreads/totals keys. A board can therefore look complete because another
    // book filled `alternate_spreads` while every DK chip is disabled. Only
    // demand the companion when DK prices something on this event at all.
    if (
      (sport === "MLB" || sport === "NCAAF") &&
      draftKingsSelections > 0 &&
      wanted.includes("alternate_spreads") &&
      alternateSpreads > 0 &&
      draftKingsAlternateSpreads === 0
    ) {
      missing.push(DRAFTKINGS_ALTERNATE_SPREADS_GAP);
    }
    if (
      (sport === "MLB" || sport === "NCAAF") &&
      draftKingsSelections > 0 &&
      wanted.includes("alternate_totals") &&
      alternateTotals > 0 &&
      draftKingsAlternateTotals === 0
    ) {
      missing.push(DRAFTKINGS_ALTERNATE_TOTALS_GAP);
    }
  }
  if (requestsPlayerProps(wanted) && props === 0) {
    missing.push("player props");
  }
  // "Some props" is not complete MLB coverage. A strikeouts-only snapshot used
  // to pass this gate, so manual top-ups skipped it forever even when the three
  // most requested baseball families were absent.
  if (sport === "MLB" && props > 0) {
    const normalizedPresent = new Set(
      [...propMarkets].map((market) => market.trim().toLowerCase()),
    );
    for (const key of PRIMARY_MLB_PROP_MARKETS) {
      const label = propMarketLabel(key);
      if (label && !normalizedPresent.has(label.toLowerCase())) {
        missing.push(`${label} props`);
      }
    }
  }
  // Same gap on a football board, where Anytime Touchdown posts hours before
  // the yardage card. Only the families the owner's list asks for are
  // demanded, so unticking one cannot leave a board incomplete forever.
  if (sport === "NFL" && props > 0) {
    const normalizedPresent = new Set(
      [...propMarkets].map((market) => market.trim().toLowerCase()),
    );
    for (const key of PRIMARY_NFL_PROP_MARKETS) {
      if (!wanted.includes(key)) continue;
      const label = propMarketLabel(key);
      if (label && !normalizedPresent.has(label.toLowerCase())) {
        missing.push(`${label} props`);
      }
    }
  }
  // Counted since this report was written, but never checked — so a game whose
  // snapshot came back with no team totals was reported fullyCovered and the
  // warmer never returned to fill them. Every other expanded market has a rule
  // here; team totals were the one gap, which made them the one market that
  // could stay permanently thin no matter how often the refresh ran.
  const teamTotalLadderClubs = [...teamTotalLinesByClub.values()].filter(
    (lines) => lines.size >= MIN_TEAM_TOTAL_LADDER_LINES,
  ).length;
  if (requestsTeamTotals(wanted)) {
    if (teamTotals === 0) {
      missing.push(TEAM_TOTALS_GAP);
    } else if (
      // Same rule as the alternate spreads above: a sport that buys only the
      // featured team total must not be chased for a ladder it never asked for.
      wanted.includes(ALTERNATE_TEAM_TOTAL_MARKET_KEY) &&
      teamTotalLadderClubs < 2
    ) {
      // The ladder is judged PER CLUB. The rule this replaces counted distinct
      // lines across the whole game and called anything above two a ladder,
      // on the theory that the featured market prices one line per club. The
      // books do not agree on that one line: on 2026-09-15 FanDuel and
      // DraftKings hung the Phillies at 4.5, Fanatics at 7.5, and the Nationals
      // sat at 2.5 — three distinct lines, so "covered" — with no ladder for
      // either club. Seven of fifteen games looked like that, every later pass
      // skipped them, and no Over 2.5 for the Phillies, Dodgers or Rays ever
      // reached the board. See MIN_TEAM_TOTAL_LADDER_LINES for the threshold.
      missing.push(ALTERNATE_TEAM_TOTALS_GAP);
    }
  }
  if (sport === "MLB") {
    if (wanted.some((key) => key.includes("1st_3_innings")) && f3 === 0) {
      missing.push("F3");
    }
    if (wanted.some((key) => key.includes("1st_5_innings")) && f5 === 0) {
      missing.push("F5");
    }
    if (wanted.some((key) => key.includes("1st_7_innings")) && f7 === 0) {
      missing.push("F7");
    }
  }
  if (requestsHalves(wanted) && halves === 0) {
    missing.push(HALVES_GAP);
  }

  return {
    eventId: event.id,
    sport,
    ...(event.league ? { league: event.league } : {}),
    matchup: `${event.away} @ ${event.home}`,
    commenceTime: event.commenceTime,
    source,
    stale,
    selectionCount: selections.length,
    props,
    propMarkets: [...propMarkets].sort((a, b) => a.localeCompare(b)),
    alternateGameLines,
    alternateSpreads,
    alternateTotals,
    teamTotals,
    teamTotalLines: teamTotalLines.size,
    teamTotalLadderClubs,
    doubleChance,
    f3,
    f5,
    f7,
    halves,
    cacheCovered: selections.length > 0,
    fullyCovered: missing.length === 0,
    missing,
  };
}

export function buildOddsCoverageReport(games: EventMarketCoverage[]) {
  const bySport: Record<
    string,
    { games: number; cacheCovered: number; fullyCovered: number }
  > = {};
  for (const game of games) {
    const row = (bySport[game.sport] ??= {
      games: 0,
      cacheCovered: 0,
      fullyCovered: 0,
    });
    row.games++;
    if (game.cacheCovered) row.cacheCovered++;
    if (game.fullyCovered) row.fullyCovered++;
  }
  return {
    totalGames: games.length,
    gamesWithExpandedBoard: games.filter((game) => game.cacheCovered).length,
    gamesFullyCovered: games.filter((game) => game.fullyCovered).length,
    cacheComplete: games.every((game) => game.cacheCovered),
    marketComplete: games.every((game) => game.fullyCovered),
    bySport,
    games,
  };
}

export type OddsCoverageReport = ReturnType<typeof buildOddsCoverageReport>;

/**
 * The team-total keys a top-up should buy — when team totals are the ONLY gap.
 *
 * Anything else missing means the board needs a real refresh, and a refresh
 * requests team totals along with everything else, so a separate top-up would
 * pay for them twice. Null rather than an empty list, so "nothing to top up"
 * cannot be mistaken for "top up nothing".
 */
export function teamTotalGapMarkets(
  missing: readonly string[],
): string[] | null {
  // Keyed off the team-total gap ALONE, whatever else the board is missing.
  // This used to return null unless team totals were the whole gap, so any
  // second gap hid the ladder from both the top-up and the gap count. The one
  // that bit was permanent: DraftKings pricing a game's featured spread and
  // total but no alternate rungs leaves "DraftKings alternate spreads" missing
  // all day, so on 2026-09-24 Braves@Reds was topped up hourly for DK keys
  // only, `alternate_team_totals` was never asked for, the run reported zero
  // ladder gaps, no catch-up was scheduled — and no Braves Over 1.5 existed.
  // Whether the rest of the gap needs a rebuy is `onlyTopUpGaps`' question.
  if (missing.includes(TEAM_TOTALS_GAP)) return [...TEAM_TOTAL_MARKET_KEYS];
  if (missing.includes(ALTERNATE_TEAM_TOTALS_GAP)) {
    return [ALTERNATE_TEAM_TOTAL_MARKET_KEY];
  }
  return null;
}

/**
 * The half keys this sport asks for, when its board is missing them.
 *
 * Derived from the request list, never a second sport set, so the top-up cannot
 * ask for a half the board never wanted — NCAAB buys the first half only, the
 * football sports buy both, and this follows whichever it is.
 *
 * Books post a college first-half line AFTER the full-game line, the same way
 * Caesars posts the MLB team-total ladder late. Without this, a board bought
 * before the half went up carried a permanent "halves" gap: not a top-up gap,
 * so `onlyTopUpGaps` was false and the only repair was a full rebuy — which the
 * one-buy-a-day cap had usually already spent. The lines then arrived the next
 * day, long after the capper needed them.
 */
export function halfGapMarkets(
  missing: readonly string[],
  sport: string,
  wantedMarkets?: readonly string[],
): string[] | null {
  if (!missing.includes(HALVES_GAP)) return null;
  const keys = requestedMarketsForSport(sport, wantedMarkets).filter((key) =>
    /_h[12]$/.test(key),
  );
  return keys.length > 0 ? keys : null;
}

/**
 * The kicking keys an NFL board asked for but does not carry.
 *
 * Books post FG Made days after the yardage card. An early Sunday board counts
 * as complete on yardage and receptions alone and is then left until its own
 * window opens, so on 2026-12-24 no Sunday game had a kicker. Kept out of
 * `missing` on purpose: there it would trigger a full rebuy to fetch two keys.
 */
export function kickingGapMarkets(
  coverage: Pick<EventMarketCoverage, "sport" | "propMarkets">,
  wantedMarkets: readonly string[],
): string[] | null {
  if (coverage.sport !== "NFL") return null;
  const label = propMarketLabel("player_field_goals");
  if (!label || coverage.propMarkets.includes(label)) return null;
  const keys = wantedMarkets.filter((key) =>
    key.startsWith("player_field_goals"),
  );
  return keys.length > 0 ? keys : null;
}

const TOP_UP_GAPS = new Set([
  TEAM_TOTALS_GAP,
  ALTERNATE_TEAM_TOTALS_GAP,
  DRAFTKINGS_ALTERNATE_SPREADS_GAP,
  DRAFTKINGS_ALTERNATE_TOTALS_GAP,
  // A half line is a few keys on a board that already exists — exactly the
  // shape a top-up is for, and far cheaper than rebuying the card to get it.
  HALVES_GAP,
]);

/**
 * Can every gap on this board be closed by a targeted top-up? When it cannot
 * (a prop family, F5, the whole board), a rebuy that is still allowed is the
 * better spend — it asks for team totals and DK companions too.
 */
export function onlyTopUpGaps(missing: readonly string[]): boolean {
  return missing.length > 0 && missing.every((gap) => TOP_UP_GAPS.has(gap));
}

/**
 * Cheap companion-market top-up for a board whose only missing coverage is
 * DraftKings' alternate game ladder. This asks for one or two featured keys,
 * not the entire MLB prop card, and is safe even after the daily board cap.
 */
export function draftKingsCompanionGapMarkets(
  missing: readonly string[],
): string[] | null {
  // Both keys. DraftKings usually files MLB alt run lines on the featured key,
  // but not always: on 2026-09-25 DK hung Phillies -1 at -122 while nine
  // `spreads,totals` top-ups came back with only its ±1.5 — the one full buy
  // that asked `alternate_spreads` ran before DK posted, and no retry asked
  // again. One credit per key that returns anything.
  const markets = [
    ...(missing.includes(DRAFTKINGS_ALTERNATE_SPREADS_GAP)
      ? ["spreads", "alternate_spreads"]
      : []),
    ...(missing.includes(DRAFTKINGS_ALTERNATE_TOTALS_GAP)
      ? ["totals", "alternate_totals"]
      : []),
  ];
  // Unlike a full-board refresh, this costs only one credit per returned key.
  // It can repair DK now even when an unrelated prop family is also missing
  // and today's full-board buy cap correctly prevents another expensive pass.
  return markets.length > 0 ? markets : null;
}
