/**
 * Pick odds/line verification for pick integrity (see docs/SCL_PICK_INTEGRITY.md §C3).
 *
 * Pure logic only — no network, no `server-only` — so it is unit-testable. The server-side fetch
 * (`fetchEventOddsForVerification` / `verifyPick`) lives in `odds-api.ts` and consumes this.
 *
 * The trust question is one-sided: fraud is *always* claiming a price BETTER than was obtainable
 * (to inflate ROI); a capper has no incentive to claim a worse price. So we don't match a
 * "correct" price — we bound how good the claimed price could plausibly be:
 *
 *   accept iff  claimedImplied >= bestAvailableImplied - tolerance
 *
 * Comparison is in IMPLIED-PROBABILITY space because American odds are non-linear (+100→+110 and
 * −110→−120 are unequal moves). "Best available" = the most bettor-favorable price across all
 * covered US books for the exact { market, side, line }. This bound remains available for
 * authorized import paths; manual SCL board selections are confirmed at selection time.
 */

import {
  firstHalfMarketKeysForSport,
  periodMarketKeysForLabel,
  periodMarketKeysForSport,
} from "@/lib/period-markets";
import {
  BTTS_MARKET_KEY,
  DOUBLE_CHANCE_MARKET_KEY,
  DRAW_NO_BET_MARKET_KEY,
  FIRST_HALF_RESULT_MARKET_KEY,
  isBttsMarket,
  isDoubleChanceMarket,
  isDrawNoBetMarket,
  isFirstHalfResultMarket,
  SOCCER_EXTRA_MARKET_KEYS,
} from "@/lib/soccer-markets";
import {
  isTeamTotalMarket,
  TEAM_TOTAL_MARKET_KEYS,
} from "@/lib/team-total-markets";

/** Verification region — US cappers bet US books; keeps per-event cost at 1× regions. */
export const VERIFY_REGIONS = "us";
/** Fetch-cache TTL (seconds). A fresh-ish snapshot near submission is enough for a bound. */
export const VERIFY_TTL_SECONDS = 600;
/** Default accept band, in implied-probability points (0.02 = 2 pts). Widen for volatile props. */
export const DEFAULT_TOLERANCE_PROB = 0.02;

/** Featured + alternate markets requested for every event (game-line verification). */
export const CORE_MARKETS = [
  "h2h",
  "spreads",
  "totals",
  "alternate_spreads",
  "alternate_totals",
  // Team totals price one club's runs, not the game's, and cappers post them
  // routinely. Both keys, for the same reason spreads and totals take both: the
  // featured key carries the main line per club and the alternate carries the
  // ladder around it.
  ...TEAM_TOTAL_MARKET_KEYS,
] as const;

/**
 * Curated player-prop market keys per SCL sport. Kept intentionally small — verify the props
 * cappers actually post, not every market The Odds API sells (each extra market is credits).
 *
 * Listed as FEATURED keys only; {@link propMarketKeysWithAlternates} appends the `_alternate`
 * variant when the provider offers a line ladder for that market.
 */
export const PRIMARY_MLB_PROP_MARKETS = [
  "pitcher_earned_runs",
  "batter_hits",
  "batter_total_bases",
] as const;

/**
 * The NFL prop families a board must carry before it counts as covered.
 *
 * Anytime Touchdown posts first. On 2026-11-21 the 01:45 ET pass bought five
 * Sunday boards while the books were pricing scorers and nothing else, and
 * "has props" called them complete: every later pass skipped them, so the
 * passing, rushing and receiving cards stayed off SCL all day while DraftKings
 * had them up by the afternoon.
 */
export const PRIMARY_NFL_PROP_MARKETS = [
  "player_pass_yds",
  "player_rush_yds",
  "player_reception_yds",
  "player_receptions",
] as const;

/**
 * Every pitcher prop line SCL offers.
 *
 * The board carries the full pitching card rather than a curated three, because
 * a capper who cannot log the walks or hits-allowed line he actually bet logs it
 * as free text — which never verifies and never reaches the auto-graded record.
 *
 * `pitcher_record_a_win` is deliberately absent: it is a Yes/No market with no
 * `point`, and the board discards a selection without a line, so requesting it
 * would be billed on every event and render nothing.
 */
export const MLB_PITCHER_PROP_MARKETS = [
  "pitcher_strikeouts",
  "pitcher_outs",
  "pitcher_earned_runs",
  "pitcher_hits_allowed",
  "pitcher_walks",
] as const;

/**
 * Every hitter prop line SCL offers, for the same reason as the pitching card.
 *
 * `batter_first_home_run` is excluded on the Yes/No-no-line rule above, and
 * `batter_fantasy_score` because no box score SCL grades from reports a fantasy
 * total — offering it would put an ungradable market on a verified-record
 * product.
 */
export const MLB_BATTER_PROP_MARKETS = [
  "batter_hits",
  "batter_total_bases",
  "batter_home_runs",
  "batter_rbis",
  "batter_runs_scored",
  "batter_hits_runs_rbis",
  "batter_singles",
  "batter_doubles",
  "batter_triples",
  "batter_walks",
  "batter_strikeouts",
  "batter_stolen_bases",
] as const;

const BASKETBALL_PROP_MARKETS = [
  "player_points",
  "player_rebounds",
  "player_assists",
  "player_threes",
  "player_blocks",
  "player_steals",
  "player_turnovers",
  "player_points_rebounds_assists",
  "player_points_rebounds",
  "player_points_assists",
  "player_rebounds_assists",
] as const;

export const PROP_MARKETS_BY_SPORT: Record<string, readonly string[]> = {
  // The pitching card first, then the hitting card — the order a book lists
  // them, and the order the board renders them in.
  //
  // Walks, strikeouts and hits appear on BOTH cards under different keys, and
  // that is not duplication: baseball reports the same three counting stats for
  // the man throwing and the man swinging. They carry separate labels and
  // separate stat keys for the reason spelled out in stats-provider's
  // STATS_BY_GROUP — a pitcher graded on his batting strikeouts would read 0 in
  // every AL game.
  MLB: [...MLB_PITCHER_PROP_MARKETS, ...MLB_BATTER_PROP_MARKETS],
  // NBA and WNBA share one basketball card: the stats provider grades both off
  // the same ESPN box-score columns, combos included.
  NBA: BASKETBALL_PROP_MARKETS,
  WNBA: BASKETBALL_PROP_MARKETS,
  NCAAB: ["player_points"],
  // The card the owners asked for, in the order a book lists it: the passer,
  // then the runner, then the receiver, then the kicker and scoring markets.
  NFL: [
    "player_pass_yds",
    "player_pass_attempts",
    "player_pass_tds",
    "player_rush_yds",
    "player_rush_attempts",
    "player_receptions",
    "player_reception_yds",
    "player_rush_reception_yds",
    "player_field_goals",
    "player_anytime_td",
  ],
  NCAAF: ["player_pass_yds", "player_rush_yds"],
  NHL: [
    "player_shots_on_goal",
    "player_goals",
    "player_points",
    "player_assists",
    "player_total_saves",
    "player_blocked_shots",
    "player_power_play_points",
    "player_faceoffs_won",
  ],
};

/** Yes/No props that have a player description but no numeric `point`. */
export const LINELESS_PROP_MARKETS: ReadonlySet<string> = new Set([
  "player_anytime_td",
]);

export function isLinelessPropMarketKey(marketKey: string): boolean {
  return LINELESS_PROP_MARKETS.has(marketKey.trim());
}

/**
 * A curated prop key plus its alternate variant.
 *
 * The Odds API exposes milestone "X+" lines (6+ strikeouts, 2+ hits) ONLY under the
 * `_alternate` key — the featured key carries just the single main line. Requesting
 * only the featured key is why alternate lines that are visible at the book never
 * appeared on the board. Game lines already did this via `alternate_spreads` /
 * `alternate_totals`; props were the gap.
 */
export function propMarketKeysWithAlternates(propKey: string): string[] {
  if (isLinelessPropMarketKey(propKey)) return [propKey];
  return [propKey, `${propKey}_alternate`];
}

/**
 * All markets requested in the single bundled per-event call for a sport.
 *
 * Period (first-N-innings) markets ride along here rather than on the bulk board
 * call: the Odds API serves non-featured markets only from the per-event
 * endpoint, which is also where per-book attribution comes from — so asking here
 * is what gives every capper F3/F5/F7 prices broken out by book.
 */
export function verificationMarkets(sclSport: string): string[] {
  const props = PROP_MARKETS_BY_SPORT[sclSport] ?? [];
  return [
    ...CORE_MARKETS,
    ...soccerExtraMarkets(sclSport),
    ...periodMarketKeysForSport(sclSport),
    ...props.flatMap(propMarketKeysWithAlternates),
  ];
}

/**
 * Soccer's non-surface markets: Double Chance, Both Teams To Score, Draw No
 * Bet, 1st Half Result and 1st Half goal totals.
 *
 * Deliberately narrow. Soccer is a wide, cheap-to-browse board — ten leagues,
 * eighty fixtures — so every market key added here is eighty credits a refresh.
 * Each earns its slot as a soccer bet cappers post that the three surface
 * markets cannot express, and each has a settlement path of its own.
 */
function soccerExtraMarkets(sclSport: string): string[] {
  return sclSport.trim().toUpperCase() === "SOCCER"
    ? [...SOCCER_EXTRA_MARKET_KEYS]
    : [];
}

/**
 * NFL game-ladder keys owners can switch on from Admin → API Credits.
 *
 * They are registered on the expanded board so the dashboard can offer a
 * toggle per key, but they stay off the default request list: sixteen
 * Sunday games times alt spreads, alt totals and both team-total keys is
 * the spend that used to keep football surface-only.
 */
export const NFL_OPT_IN_GAME_LADDER_MARKETS = [
  "alternate_spreads",
  "alternate_totals",
  ...TEAM_TOTAL_MARKET_KEYS,
] as const;

/**
 * Markets needed only after a user opens a game. Featured h2h/spreads/totals
 * already arrive on the shared slate, so rebilling them here wastes three
 * credits per event without adding a selectable line.
 */
/**
 * Sports whose per-event board buys the whole matrix: alt ladders, team totals,
 * periods and the player card. Every key here must already grade — basketball
 * halves settle off ESPN quarter line-scores and props off the box score.
 */
const FULL_MATRIX_SPORTS: ReadonlySet<string> = new Set(["MLB", "NBA", "WNBA"]);

export function expandedBoardMarkets(sclSport: string): string[] {
  // Tennis surface boards already request the featured spread and total, but
  // books often expose their useful game ladders only from the per-event
  // endpoint. Keep this to full-match markets: set markets need a dedicated
  // result feed before SCL can grade them safely.
  if (sclSport === "TENNIS") {
    // Featured spreads/totals are requested on the tournament surface too, but
    // US pick-form books often return moneyline only. The per-event call is
    // what actually carries Bovada/BetRivers game lines plus the alt ladder.
    return ["spreads", "totals", "alternate_spreads", "alternate_totals"];
  }
  // Surface h2h/spreads/totals already carry soccer's game lines; the per-event
  // call adds the soccer extras, which the bulk endpoint does not serve.
  if (sclSport === "SOCCER") return [...SOCCER_EXTRA_MARKET_KEYS];
  // NFL's catalog is halves and player props plus the owner-toggled game
  // ladder (alt spreads/totals and team totals). Halves already grade off
  // ESPN quarter line-scores; the ladder keys are billed only when an owner
  // switches them on.
  if (sclSport === "NFL") {
    return [
      ...NFL_OPT_IN_GAME_LADDER_MARKETS,
      ...periodMarketKeysForSport(sclSport),
      ...(PROP_MARKETS_BY_SPORT.NFL ?? []).flatMap(
        propMarketKeysWithAlternates,
      ),
    ];
  }
  // NCAAF keeps its featured h2h/spreads/totals on the shared slate. Owners can
  // opt into only the two full-game alternate ladders from the API Credit
  // Dashboard; player props stay off until their grading feed is supported.
  // DraftKings still files those alt rungs on featured `spreads`/`totals` —
  // {@link withFeaturedGameLineCompanions} adds those keys at fetch time.
  if (sclSport === "NCAAF") {
    return ["alternate_spreads", "alternate_totals"];
  }
  // College basketball has a much wider daily slate than the pro leagues, so
  // the scheduled card stays focused: the two owner-requested game ladders plus
  // the FIRST-half lines, which are a headline college market rather than an
  // extra. Player points remain available to on-demand verification, but are
  // not pre-bought for every NCAAB fixture.
  //
  // First half only. The second half is an in-game market that books do not
  // post pre-tip, and on a slate this wide asking for it would pay the catalog
  // read for a key nothing is pricing, every fixture of the day. Both halves
  // already GRADE (`halfBox` treats NCAAB halves as single line-score periods),
  // so this is a buying decision, not a grading limit.
  if (sclSport === "NCAAB") {
    return [
      "alternate_spreads",
      "alternate_totals",
      ...firstHalfMarketKeysForSport(sclSport),
    ];
  }
  if (sclSport === "NHL") {
    return [
      "alternate_spreads",
      "alternate_totals",
      ...PROP_MARKETS_BY_SPORT.NHL.flatMap(propMarketKeysWithAlternates),
    ];
  }
  if (!FULL_MATRIX_SPORTS.has(sclSport)) return [];
  const props = PROP_MARKETS_BY_SPORT[sclSport] ?? [];
  return [
    "alternate_spreads",
    "alternate_totals",
    ...TEAM_TOTAL_MARKET_KEYS,
    ...periodMarketKeysForSport(sclSport),
    ...props.flatMap(propMarketKeysWithAlternates),
  ];
}

/**
 * Extra Odds API keys a requested expanded list must actually buy.
 *
 * The dashboard can ask for only `alternate_spreads` / `alternate_totals`.
 * DraftKings files MLB and NCAAF alt rungs on the featured `spreads` /
 * `totals` keys. Buying the alternate keys alone leaves those rungs absent on
 * the DK rail even after a green expanded run. Companions stay off the
 * owner-facing market list so the dashboard still shows the two ladders they
 * opted into; they are billed because they are fetched.
 */
export function withFeaturedGameLineCompanions(
  sport: string,
  markets: readonly string[],
): string[] {
  const companionGameLines = new Set(["MLB", "NCAAF"]).has(
    sport.trim().toUpperCase(),
  );
  const ordered: string[] = [];
  const seen = new Set<string>();
  const add = (key: string) => {
    if (seen.has(key)) return;
    seen.add(key);
    ordered.push(key);
  };
  for (const market of markets) {
    if (companionGameLines && market === "alternate_spreads") add("spreads");
    if (companionGameLines && market === "alternate_totals") add("totals");
    add(market);
  }
  return ordered;
}

/**
 * Markets an unmanaged or unconfigured run actually asks for.
 *
 * For most sports this is the full catalog. NFL's game ladder is registered
 * so owners can turn it on, but a run that has not been told to buy it
 * still spends only halves and player props.
 */
/**
 * NCAAB alternate first-half ladders owners can switch on from Admin → API
 * Credits.
 *
 * The featured first-half spread, total and moneyline ARE bought by default —
 * they are what a capper logs. The alternate rungs are not: college basketball
 * runs to two hundred fixtures a day, the request list stays under
 * `CATALOG_WORTH_READING_MARKETS` so every key is billed whether a book prices
 * it or not, and US books rarely post an alternate first-half ladder outside
 * the majors. Two keys a game across that slate buys very little.
 */
export const NCAAB_OPT_IN_HALF_LADDER_MARKETS = [
  "alternate_spreads_h1",
  "alternate_totals_h1",
] as const;

/** Keys registered for the dashboard toggle but kept off the default buy. */
const OPT_IN_EXPANDED_MARKETS: Record<string, readonly string[]> = {
  NFL: NFL_OPT_IN_GAME_LADDER_MARKETS,
  NCAAB: NCAAB_OPT_IN_HALF_LADDER_MARKETS,
};

export function defaultExpandedBoardMarkets(sclSport: string): string[] {
  const markets = expandedBoardMarkets(sclSport);
  const optIn = OPT_IN_EXPANDED_MARKETS[sclSport.trim().toUpperCase()];
  if (!optIn) return markets;
  const skip = new Set<string>(optIn);
  return markets.filter((key) => !skip.has(key));
}

/**
 * Human labels for the curated prop markets (Odds API key → display). The board stores the label
 * as the Play's `market` (so it reads "Strikeouts", not `pitcher_strikeouts`) and verification maps
 * it back via {@link marketKeysForMarket}.
 */
export const PROP_MARKET_LABEL: Record<string, string> = {
  pitcher_strikeouts: "Strikeouts",
  pitcher_outs: "Outs",
  pitcher_earned_runs: "Earned Runs",
  batter_hits: "Hits",
  batter_total_bases: "Total Bases",
  batter_home_runs: "Home Runs",
  batter_rbis: "RBIs",
  batter_runs_scored: "Runs Scored",
  batter_hits_runs_rbis: "Hits+Runs+RBIs",
  batter_singles: "Singles",
  batter_doubles: "Doubles",
  batter_triples: "Triples",
  batter_stolen_bases: "Stolen Bases",
  // Walks and strikeouts are priced for BOTH the hitter and the pitcher, and the
  // two settle from different halves of the box score. The labels say which is
  // which — a shared "Walks" would collapse in PROP_LABEL_TO_KEY and send every
  // hitter's walk pick to the pitching line.
  batter_walks: "Walks",
  batter_strikeouts: "Batter Strikeouts",
  pitcher_walks: "Walks Allowed",
  // Distinct from "Hits" on purpose — these are two different markets on two
  // different stat lines, and PROP_LABEL_TO_KEY requires unique labels.
  pitcher_hits_allowed: "Hits Allowed",
  player_points: "Points",
  player_rebounds: "Rebounds",
  player_assists: "Assists",
  player_threes: "3-Pointers",
  player_points_rebounds_assists: "Pts+Reb+Ast",
  player_points_rebounds: "Pts+Reb",
  player_points_assists: "Pts+Ast",
  player_rebounds_assists: "Reb+Ast",
  player_blocks: "Blocks",
  player_steals: "Steals",
  player_turnovers: "Turnovers",
  player_pass_yds: "Passing Yds",
  player_pass_attempts: "Pass Attempts",
  player_pass_tds: "Passing TDs",
  player_rush_yds: "Rushing Yds",
  player_rush_attempts: "Rush Attempts",
  player_receptions: "Receptions",
  player_reception_yds: "Receiving Yds",
  player_rush_reception_yds: "Rush+Rec Yds",
  player_field_goals: "FG Made",
  player_anytime_td: "Anytime Touchdown",
  player_shots_on_goal: "Shots On Goal",
  player_goals: "Goals",
  player_total_saves: "Saves",
  player_blocked_shots: "Blocked Shots",
  player_power_play_points: "Power Play Points",
  player_faceoffs_won: "Faceoffs Won",
};

/**
 * Display label for a prop market key, alternate variants included.
 *
 * The `_alternate` markets carry the milestone ladder ("6+ strikeouts", "2+
 * hits") that the featured key does not — which is exactly why
 * `propMarketKeysWithAlternates` requests both. But normalization looked the
 * raw key up in PROP_MARKET_LABEL, which holds featured keys only, so every
 * alternate market was fetched, BILLED, and then silently dropped: cappers saw
 * only the single main line and the ladder never reached the board.
 *
 * Game lines never had this problem because BOARD_MARKETS lists
 * `alternate_spreads` / `alternate_totals` explicitly. Props now fold the same
 * way, by suffix rather than by restating all thirteen labels.
 */
export function propMarketLabel(marketKey: string): string | undefined {
  const key = marketKey.trim();
  return (
    PROP_MARKET_LABEL[key] ?? PROP_MARKET_LABEL[key.replace(/_alternate$/, "")]
  );
}

/** Reverse of PROP_MARKET_LABEL (display label → Odds API key). Labels are unique. */
const PROP_LABEL_TO_KEY: Record<string, string> = Object.fromEntries(
  Object.entries(PROP_MARKET_LABEL).map(([key, label]) => [label, key]),
);

/**
 * Map a Play's `market` to the Odds API market keys to verify against. The board writes
 * "Moneyline"/"Spread"/"Total" for game lines (each bundling its featured + alternate key so a pick
 * at any line matches) and a prop label like "Strikeouts" for props (resolved back to its key).
 * An unrecognized value is passed through as-is (already a market key).
 */
export const GAME_MARKET_KEYS: Record<string, string[]> = {
  Moneyline: ["h2h"],
  Spread: ["spreads", "alternate_spreads"],
  Total: ["totals", "alternate_totals"],
};

export function marketKeysForMarket(market: string): string[] {
  const m = market.trim();
  if (GAME_MARKET_KEYS[m]) return GAME_MARKET_KEYS[m];
  // Before the period lookup: "1st Half Result" parses as a half with no kind,
  // which that lookup cannot price.
  if (isFirstHalfResultMarket(m)) return [FIRST_HALF_RESULT_MARKET_KEY];
  if (isDrawNoBetMarket(m)) return [DRAW_NO_BET_MARKET_KEY];
  // Checked before the prop table: a period label is a game line, not a prop,
  // and it has no `_alternate` variant to bundle.
  const periodKeys = periodMarketKeysForLabel(m);
  if (periodKeys) return periodKeys;
  // Also a game line, not a prop. A pick taken off the alternate ladder has to
  // be priced against both keys or verification cannot find the line it was
  // logged at.
  if (isTeamTotalMarket(m)) return [...TEAM_TOTAL_MARKET_KEYS];
  // Also a game line. Double Chance has no alternate ladder — the three
  // combinations are the whole market.
  if (isDoubleChanceMarket(m)) return [DOUBLE_CHANCE_MARKET_KEY];
  if (isBttsMarket(m)) return [BTTS_MARKET_KEY];
  // A pick logged at a milestone line (6+ strikeouts) lives in the alternate
  // market, so verification has to look in both or it would fail to price it.
  const propKey = PROP_LABEL_TO_KEY[m];
  if (propKey) return propMarketKeysWithAlternates(propKey);
  return [m];
}

// ── implied-probability + best-available math ────────────────────────────────

/** American odds → implied probability (with vig), in [0,1]. */
export function impliedProbFromAmerican(american: number): number {
  if (american === 0) return 1;
  return american > 0 ? 100 / (american + 100) : -american / (-american + 100);
}

/** The most bettor-favorable American price (lowest implied prob) in a list, or null if empty. */
export function bestAvailableAmerican(prices: number[]): number | null {
  let best: number | null = null;
  let bestImplied = Infinity;
  for (const p of prices) {
    const implied = impliedProbFromAmerican(p);
    if (implied < bestImplied) {
      bestImplied = implied;
      best = p;
    }
  }
  return best;
}

/** Median American price (a robust central reference for ranking), or null if empty. */
export function medianAmerican(prices: number[]): number | null {
  if (prices.length === 0) return null;
  const sorted = [...prices].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
    : sorted[mid];
}

/**
 * Board-confirmation tolerance, as a fraction of PAYOUT.
 *
 * {@link verifyOdds} bounds a live-fetched verification in probability points,
 * which is right when the reference was fetched seconds ago. Board confirmation
 * asks a different question — "could SCL's board have shown this price?" — of a
 * cached reference that is minutes to hours old, so it needs a band wide enough
 * for ordinary movement and shaped by what the inflation is actually worth.
 *
 * A flat probability band is the wrong shape for that: two points is ~2.5% of
 * payout at −450 but ~25% at +900, so it pinches honest favorites while waving
 * through the longshot inflation that pays best. Bounding payout instead is 8%
 * everywhere — TIGHTER than the flat band above roughly +300, looser below it.
 *
 * 8% is measured, not chosen: replayed against 248 real legs and the cached
 * board rows they were captured from, it refuses none, and the widest genuine
 * drift observed was 6.95%.
 */
export const BOARD_PAYOUT_TOLERANCE = 0.08;

/**
 * Is a captured price plausibly one the board offered, allowing for drift?
 *
 * One-sided, like {@link verifyOdds}: a claim that pays LESS than the board's
 * best is always fine (nobody inflates a record downward); a claim that pays
 * more than `payoutTolerance` above it is refused.
 */
export function boardPriceIsPlausible(params: {
  claimedAmerican: number;
  availableAmerican: number[];
  payoutTolerance?: number;
}): boolean {
  const tolerance = params.payoutTolerance ?? BOARD_PAYOUT_TOLERANCE;
  const best = bestAvailableAmerican(params.availableAmerican);
  if (best === null) return false;
  const claimedImplied = impliedProbFromAmerican(params.claimedAmerican);
  if (!(claimedImplied > 0)) return false;
  // Decimal payout is 1/implied, so "claimed pays no more than tolerance above
  // the best board price" is bestImplied / claimedImplied <= 1 + tolerance.
  return impliedProbFromAmerican(best) / claimedImplied <= 1 + tolerance;
}

export type VerifyResult =
  | {
      status: "verified";
      bestAvailable: number;
      reference: number | null;
      claimedImplied: number;
      bestImplied: number;
    }
  | {
      status: "rejected";
      bestAvailable: number;
      reference: number | null;
      reason: string;
      claimedImplied: number;
      bestImplied: number;
    }
  | { status: "unverifiable"; reason: string };

/**
 * One-sided bound in implied-probability space. Pure.
 * `availableAmerican` = every price offered for the exact { market, side, line } across books.
 */
export function verifyOdds(params: {
  claimedAmerican: number;
  availableAmerican: number[];
  toleranceProb?: number;
}): VerifyResult {
  const { claimedAmerican, availableAmerican } = params;
  const tolerance = params.toleranceProb ?? DEFAULT_TOLERANCE_PROB;
  const best = bestAvailableAmerican(availableAmerican);
  if (best === null) {
    return {
      status: "unverifiable",
      reason: "No covered book offered this market/side/line at capture time.",
    };
  }
  const claimedImplied = impliedProbFromAmerican(claimedAmerican);
  const bestImplied = impliedProbFromAmerican(best);
  const reference = medianAmerican(availableAmerican);
  // Claimed price is "better than obtainable" when its implied prob is meaningfully BELOW the
  // best book's implied prob (a longer price than anyone offered).
  if (claimedImplied < bestImplied - tolerance) {
    const sign = (n: number) => (n > 0 ? `+${n}` : `${n}`);
    return {
      status: "rejected",
      bestAvailable: best,
      reference,
      claimedImplied,
      bestImplied,
      reason: `Claimed ${sign(claimedAmerican)} is better than the best available (${sign(best)}) beyond tolerance.`,
    };
  }
  return {
    status: "verified",
    bestAvailable: best,
    reference,
    claimedImplied,
    bestImplied,
  };
}

// ── per-event odds payload extraction ────────────────────────────────────────

export type RawOutcome = {
  name: string;
  price: number;
  point?: number;
  description?: string;
};
export type RawMarket = {
  key: string;
  /**
   * Odds API ISO timestamp for when this market was last updated.
   *
   * The per-event odds endpoint — the only source of props, alternate ladders
   * and period markets — carries the timestamp here and not on the bookmaker.
   * `normalizeEventBoard` read `bookmakers[].last_update` alone, so every row
   * it ever produced landed with no capture time: 0 of 2,620 rows on an NBA
   * event board, against 20 of 20 on the surface board built from the slate
   * endpoint, and the same 0% back through the August snapshot archive for
   * MLB, WNBA, tennis and soccer. With no timestamp nothing downstream can
   * tell that a prop price is hours old, which is how an 09:50 ET alternate
   * rung was still being offered, and verified, at 17:42 ET.
   */
  last_update?: string;
  outcomes: RawOutcome[];
};
export type RawBookmaker = {
  /** Odds API bookmaker key (e.g. draftkings). Required for per-book attribution. */
  key?: string;
  title?: string;
  /** Odds API ISO timestamp for when this bookmaker's lines were last updated. */
  last_update?: string;
  markets?: RawMarket[];
};
export type RawEventOdds = {
  id: string;
  bookmakers?: RawBookmaker[];
};

export type PriceFilter = {
  marketKeys: string[];
  side: string;
  line?: number;
  player?: string;
};

/**
 * Collect every American price offered for a specific { marketKeys, side, line, player } across
 * books on a per-event odds payload. `marketKeys` groups a featured market with its alternate
 * (e.g. ["spreads","alternate_spreads"]). When `bookKeys` is non-empty, only those bookmakers
 * count (capper verified against the books they bet). Empty/omitted = all books on the payload
 * (today's regions=us behavior). Pure — no network.
 */
export function collectAvailablePrices(
  event: RawEventOdds,
  filter: PriceFilter,
  opts?: { bookKeys?: readonly string[] },
): number[] {
  const wantSide = filter.side.trim().toLowerCase();
  const wantPlayer = filter.player?.trim().toLowerCase();
  const allowed =
    opts?.bookKeys && opts.bookKeys.length > 0
      ? new Set(opts.bookKeys.map((k) => k.toLowerCase()))
      : null;
  const prices: number[] = [];
  for (const bm of event.bookmakers ?? []) {
    if (allowed) {
      const key = bm.key?.trim().toLowerCase();
      if (!key || !allowed.has(key)) continue;
    }
    for (const market of bm.markets ?? []) {
      if (!filter.marketKeys.includes(market.key)) continue;
      for (const o of market.outcomes ?? []) {
        if (typeof o.price !== "number") continue;
        if (o.name.trim().toLowerCase() !== wantSide) continue;
        if (
          filter.line !== undefined &&
          (typeof o.point !== "number" ||
            Math.abs(o.point - filter.line) > 1e-6)
        ) {
          continue;
        }
        if (
          wantPlayer &&
          (o.description ?? "").trim().toLowerCase() !== wantPlayer
        ) {
          continue;
        }
        prices.push(Math.round(o.price));
      }
    }
  }
  return prices;
}

/**
 * Honest American price for one book on a market identity, or null when that book has no line
 * (UI renders "—"; never substitutes another book's price). Pure.
 */
export function getOddsForBook(
  event: RawEventOdds,
  marketKey: string,
  bookKey: string,
  outcome: { side: string; line?: number; player?: string },
): number | null {
  const prices = collectAvailablePrices(
    event,
    {
      marketKeys: [marketKey],
      side: outcome.side,
      line: outcome.line,
      player: outcome.player,
    },
    { bookKeys: [bookKey] },
  );
  return bestAvailableAmerican(prices);
}

/**
 * Live American price for a board line identity. When `bookKey` is set, only that
 * book counts (honest null if suspended). Otherwise best across `bookKeys` or all
 * books on the payload. Pure — used by the M5 odds-movement guard.
 */
export function liveLineAmerican(
  event: RawEventOdds,
  params: {
    marketKeys: string[];
    side: string;
    line?: number;
    player?: string;
    /** Capture book on the pick — preferred single-book live price. */
    bookKey?: string | null;
    /** Capper profile books when no capture book (empty = all on payload). */
    bookKeys?: readonly string[];
  },
): number | null {
  if (params.bookKey) {
    for (const mk of params.marketKeys) {
      const price = getOddsForBook(event, mk, params.bookKey, {
        side: params.side,
        line: params.line,
        player: params.player,
      });
      if (price != null) return price;
    }
    return null;
  }
  const filterKeys =
    params.bookKeys && params.bookKeys.length > 0 ? params.bookKeys : undefined;
  const prices = collectAvailablePrices(
    event,
    {
      marketKeys: params.marketKeys,
      side: params.side,
      line: params.line,
      player: params.player,
    },
    filterKeys ? { bookKeys: filterKeys } : undefined,
  );
  return bestAvailableAmerican(prices);
}

// ── pick-integrity decision (C1 pre-game lock + C3 odds + trust tier) ─────────

/** Provenance of a pick — mirrors the Prisma `PickSource` enum. */
export type PickSourceKind =
  | "MANUAL"
  | "IMPORTED_X"
  | "IMPORTED_DISCORD"
  | "IMPORTED_TELEGRAM"
  | "SCREENSHOT_OCR";

/** Public trust tier — mirrors the Prisma `VerificationTier` enum. */
export type VerificationTierValue =
  | "AUTO_VERIFIED"
  | "VERIFIED"
  | "SELF_REPORTED";

export type PickIntegrityInput = {
  now: Date;
  /** Scheduled start; null when the pick isn't bound to a known event (legacy free-text). */
  eventStartsAt: Date | null;
  /** True once the pick carries an event id + a structured side (C2). */
  eventBound: boolean;
  /** Result of the C3 odds check, or null when verification wasn't attempted. */
  verify: VerifyResult | null;
  source: PickSourceKind;
};

export type PickIntegrityDecision =
  | {
      accept: true;
      loggedPreGame: boolean;
      oddsVerified: boolean;
      tier: VerificationTierValue;
    }
  | { accept: false; reason: string };

/**
 * The single trust gate for a newly submitted pick. Pure — the server action supplies `now`, the
 * event start, and an optional verify result. Pick availability must not depend on an external
 * odds service, so only the first two checks gate submission:
 *
 *   C1 — a known start time that has already passed (no post-game logging, ever).
 *   C2 — the pick is bound to a known event and structured selection.
 *   C3 — a manual board selection is confirmed from the captured board payload and labeled
 *        VERIFIED; authorized imports still require a successful odds check.
 *
 * Missing, moved, unavailable, or rejected follow-up odds never downgrade a confirmed manual
 * board selection. The same verified bar reached through an authorized connector is AUTO_VERIFIED.
 */
export function decidePickIntegrity(
  input: PickIntegrityInput,
): PickIntegrityDecision {
  const { now, eventStartsAt, eventBound, verify, source } = input;

  if (eventStartsAt !== null && now.getTime() >= eventStartsAt.getTime()) {
    return {
      accept: false,
      reason:
        "This event has already started — picks lock at the scheduled start time.",
    };
  }
  const loggedPreGame =
    eventStartsAt !== null && now.getTime() < eventStartsAt.getTime();

  if (!eventBound || !loggedPreGame) {
    return {
      accept: false,
      reason: "Select a pre-game line from the SCL odds board.",
    };
  }
  if (source === "MANUAL") {
    return {
      accept: true,
      loggedPreGame,
      oddsVerified: true,
      tier: "VERIFIED",
    };
  }

  if (!verify || verify.status !== "verified") {
    return {
      accept: true,
      loggedPreGame,
      oddsVerified: false,
      tier: "SELF_REPORTED",
    };
  }

  return {
    accept: true,
    loggedPreGame,
    oddsVerified: true,
    tier: "AUTO_VERIFIED",
  };
}
